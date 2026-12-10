// A Google Drive-fuvarmegbízás-import ÖNÁLLÓ (nem Claude-alapú) motorja.
//
// Eddig ezt egy ütemezett Claude-feladat (routine) végezte: elolvasta a Drive
// mappát, kiolvasta a megbízás adatait, és beküldte a /api/fuvarozas/
// drive-import végpontra. Ez a mechanikus, szöveg-kiolvasás-jellegű munka
// nem igényli Claude érvelését — ezért ez a modul közvetlenül, egy olcsó
// LLM-mel (OpenRouter-en keresztül, pl. Gemini Flash) végzi ugyanezt:
//
//   Google Drive (service account) --text--> OpenRouter (Gemini) --JSON--> letrehoz()
//
// KIVÉTEL: a Duvenbeck gépi sablonját NEM nyelvi modell olvassa, hanem a
// lib/fuvarozas/duvenbeck.ts determinisztikus értelmezője. Két oka van: a
// hasábos PDF-elrendezést a modell rendre félreolvasta (város nélküli cím,
// megrendelőként a saját cégünk, találomra választott hivatkozási szám), és
// egy fuvarhoz két dokumentum érkezik (megbízás + rakománylista), amiket
// EGY sorba kell összefűzni — lásd lib/fuvarozas/duvenbeck-import.ts.
//
// Két belépési pont hívja ezt a modult:
// - app/api/fuvarozas/drive-sync/route.ts — a Railway cron szolgáltatás
//   óránként ezt hívja HTTP POST-tal.
// - lib/fuvarozas/drive-sync.ts ("use server") — a "Bér fuvarok —
//   folyamatban" lista "Frissítés" gombja hívja közvetlenül, szerver-akcióként.
//
// NEM "use server" fájl — plain Node modul, mert googleapis/pdf-parse/
// mammoth importokat és sok segédfüggvényt tartalmaz (a "use server" fájlok
// kizárólag async függvényeket exportálhatnak).

// Csak a Drive v3 kliens (audit DEP-4: a teljes googleapis csomag 209 MB volt).
import { toroljIdovonalCachet } from "@/lib/fuvarozas/idovonal-cache";
import { auth as googleAuth, drive as googleDrive } from "@googleapis/drive";
import { egyetlenPeldanyban, query, ZAR_KULCS } from "@/lib/db";
import {
  letrehoz,
  setFuvarFuvardij,
  setFuvarFizetesiHatarido,
  setFuvarPostazasiCim,
} from "@/lib/fuvarozas/megbizasok";
import { normalizaltCegKulcs, type FuvardijPenznem } from "@/lib/fuvarozas/fuvar-constants";
import { findJarmuInSzoveg, jarmuLabel } from "@/lib/fuvarozas/vehicles";
import {
  mentDuvenbeckDokumentumot,
  ismertDriveFileIdk,
  ujUtonFeldolgozottFileIdk,
} from "@/lib/fuvarozas/duvenbeck-import";
import { normalizaltSzoveg, torzsSzoveg } from "@/lib/fuvarozas/import/normalizalas";
import { bontsMegallokra, cimPontossaga } from "@/lib/fuvarozas/varos";
import { regiMegalloHivatkozasokTorlese } from "@/lib/megbizasok/megallo";
import { pdfSzovegElemek } from "@/lib/fuvarozas/import/pdf-elemek";
import { importModellek, oldalKepek } from "@/lib/fuvarozas/import/oldal-kepek";
import { importGyanu, kiolvasottIgazolas } from "@/lib/fuvarozas/kiolvasas-kepes-alap";
import { EXCEL_MIME_TIPUSOK, excelMegbizasnakLatszik, excelSzovege, excelUaKifogas } from "@/lib/fuvarozas/import/excel";
import { felismerPartner, PARTNEREK, partnerKodSzerint } from "@/lib/fuvarozas/import/partnerek";
import { frissitsdFuvarozas2Modellt } from "@/lib/fuvarozas2/modell-szinkron";
import { ellenorizKivontFuvart, type KivontFuvar } from "@/lib/fuvarozas/import/ellenorzes";
import { dontsLerakasNapot, type LerakasNapDontes } from "@/lib/fuvarozas/import/lerakas-nap";
import { becsultTavolsag } from "@/lib/fuvarozas2/ures-km";
import { cimkesIdopontokIratbol, osszesFelrakoCime, osszesLerakoCime, soforAdatokKivonatbol, vanSoforAdat, type SoforAdatok } from "@/lib/fuvarozas/sofor-adatok";
import {
  rogzitNaplot,
  nyersSzoveggelNaplozottFileIdk,
  nemMegbizasnakNaplozottFileIdk,
  azonosSzoveguIsmertIrat,
  azonosHivatkozasuFuvar,
  csatolIratotFuvarhoz,
  hianyzoDuvenbeckParja,
} from "@/lib/fuvarozas/import/naplo";

const DRIVE_FOLDER_ID = "1JNUvwN30It3_rooGkeTGTpkO4K9bix2n";

/**
 * A Duvenbeck gépi fájlnevei. Csak arra szolgál, hogy eldöntsük: egy MÁR ISMERT
 * fájlt érdemes-e újraolvasni. Ha egy Duvenbeck-iratot még nem a
 * determinisztikus úton dolgoztunk fel, akkor a hozzá tartozó (nyelvi modellel
 * készült, hibás) sor még fogja a fájlt, és csak újraolvasással váltható le.
 * Az újraolvasás ingyenes — reguláris kifejezés, nem nyelvi modell —, és a
 * fájl utána bekerül a fuvar_dokumentumok táblába, tehát legfeljebb egyszer fut le.
 */
const DUVENBECK_FAJLNEV = /^(TA|FRALI)\d+_V\d+\.pdf$/i;
const MAX_POTLAS_SORONKENT = 5;

export type DriveSyncEredmeny = {
  ujFuvarok: number;
  potoltSorok: number;
  vizsgaltFajlok: number;
  /** Meglévő fuvarhoz csatolt dokumentumok (pl. egy megbízás rakománylistája) — lásd lib/fuvarozas/duvenbeck-import.ts. */
  osszefuzottDokumentumok: number;
  /** Régi, nyelvi modellel beolvasott sorok, amiket a determinisztikus feldolgozás leváltott. */
  levaltottRegiSorok: number;
  /** Iratok, amikből SZÁNDÉKOSAN nem lett sor, mert hiányos volt — lásd fuvar_import_naplo. */
  elutasitottIratok: number;
  /** Korábban beolvasott sorok, amelyek megrendelőjét a partner-sablon utólag helyesbítette — lásd megrendelokHelyesbitese. */
  helyesbitettMegrendelok: number;
  /** Emberi döntést igénylő esetek (pl. már kiszámlázott régi sor) — nem hiba. */
  figyelmeztetesek: string[];
  hibak: string[];
};

/** A Drive service account hitelesítő adatai — GOOGLE_SERVICE_ACCOUNT_KEY env var, a teljes JSON kulcsfájl szövegeként. */
function driveClient() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!raw) {
    throw new Error(
      "Hiányzik a GOOGLE_SERVICE_ACCOUNT_KEY környezeti változó (a Google Cloud service account JSON kulcsa)."
    );
  }
  const credentials = JSON.parse(raw);
  const auth = new googleAuth.GoogleAuth({
    credentials,
    // Teljes Drive-jog (2026-09-17): az e-mailből jött megbízás-iratok ide
    // töltődnek fel (feltoltMegbizasIratot). A "drive.file" nem lenne elég,
    // mert az csak az app által létrehozott fájlokat látná, a megbízás-PDF-eket
    // nem. A service account a Fuvarmegbizások mappán Szerkesztő.
    scopes: ["https://www.googleapis.com/auth/drive"],
  });
  // Időkorlát minden Drive-hívásra (audit A7): egy beakadt kérés eddig
  // újraindításig fogta a driveSync zárat, és a szinkron nem futott többé.
  // 90 s, mint az OpenRouter-hívásé — egy nagy PDF letöltése is belefér.
  return googleDrive({ version: "v3", auth, timeout: 90_000 });
}

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
};

/** Egyértelműen NEM fuvarmegbízás-dokumentum (összesítő/párosító táblázat stb.) — a fájlnév alapján kiszűrve. */
function nyilvanvaloanNemMegbizas(nev: string): boolean {
  const n = nev.toLowerCase();
  return /összesít|osszesit|párosítás|parositas|summary|napló|naplo/.test(n);
}

const TAMOGATOTT_MIME_TIPUSOK = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
  "application/vnd.google-apps.document", // Google Docs
  "application/msword", // régi Word .doc (2026-10-19: „fuvarmegbízás 2 (1)(127).doc” csendben kimaradt)
  ...EXCEL_MIME_TIPUSOK, // Excel-megbízás (2026-10-06: Endo-Star, régi .xls sablon) — lib/fuvarozas/import/excel.ts
]);
async function listazDriveFajlok(drive: ReturnType<typeof driveClient>): Promise<DriveFile[]> {
  // LAPOZVA (2026-12-10): egy lekérés legfeljebb egy oldalt ad. 2026-11-12
  // óta több mint 200 fájl van a mappában, és a régi egyoldalas (pageSize
  // 200) lekérés a többit — köztük az új megbízásokat — sosem látta.
  const osszes: { id?: string | null; name?: string | null; mimeType?: string | null }[] = [];
  let pageToken: string | undefined;
  for (let oldal = 0; oldal < 50; oldal++) {
    const res = await drive.files.list({
      q: `'${DRIVE_FOLDER_ID}' in parents and trashed = false`,
      fields: "nextPageToken, files(id, name, mimeType)",
      pageSize: 1000,
      pageToken,
    });
    osszes.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
    if (!pageToken) break;
  }
  return osszes
    .filter((f): f is DriveFile => !!f.id && !!f.name && !!f.mimeType)
    .filter((f) => TAMOGATOTT_MIME_TIPUSOK.has(f.mimeType))
    .filter((f) => !nyilvanvaloanNemMegbizas(f.name));
}

/**
 * Egy Drive-fájl nyers tartalma a service accounttal — a sofőr mobil nézete
 * ezen keresztül nyitja meg a megbízást és a rakománylistát.
 *
 * Miért kell proxy: a fuvar_dokumentumok.dokumentum_url a Drive saját
 * megtekintő-linkje, amit csak olyan Google-fiók nyit meg, amivel a mappa
 * meg van osztva. A sofőr telefonján ilyen fiók nincs, viszont a
 * szinkronizáló service account amúgy is olvassa ezt a mappát — tehát a
 * fájlt a mi szerverünk adja ki, a mi jogosultság-ellenőrzésünk mögött.
 */
export async function letoltDriveFajl(fileId: string): Promise<{ buffer: Buffer; mimeType: string; nev: string }> {
  const drive = driveClient();
  const meta = await drive.files.get({ fileId, fields: "id, name, mimeType" });
  const res = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  return {
    buffer: Buffer.from(res.data as ArrayBuffer),
    mimeType: meta.data.mimeType ?? "application/octet-stream",
    nev: meta.data.name ?? fileId,
  };
}

/**
 * Egy e-mailből érkezett megbízás-irat feltöltése a FIGYELT mappába — onnan
 * a szokásos drive-sync veszi fel (nincs külön import-út). A Gmail-figyelő
 * (lib/fuvarozas2/levelek-core.ts) hívja.
 */
export async function feltoltMegbizasIratot(
  nev: string,
  mimeType: string,
  tartalom: Buffer
): Promise<{ id: string; url: string }> {
  const drive = driveClient();
  const { Readable } = await import("node:stream");
  const res = await drive.files.create({
    requestBody: { name: nev, parents: [DRIVE_FOLDER_ID], mimeType },
    media: { mimeType, body: Readable.from(tartalom) },
    fields: "id, webViewLink",
  });
  if (!res.data.id) throw new Error("A Drive nem adott vissza fájl-azonosítót.");
  return { id: res.data.id, url: res.data.webViewLink ?? `https://drive.google.com/file/d/${res.data.id}/view` };
}

/**
 * A fájl szöveges tartalma — PDF-hez pdf-parse, DOCX-hez mammoth, .doc-hoz
 * word-extractor, Google
 * Docs-hoz natív export. PDF-nél a letöltött bájtok is visszajönnek, hogy a
 * hasábos partner-sablonok koordinátás olvasója (pdf-elemek.ts) ugyanabból
 * a letöltésből dolgozhasson.
 */
async function fajlSzovege(
  drive: ReturnType<typeof driveClient>,
  file: DriveFile
): Promise<{ szoveg: string; pdfBuffer: Buffer | null }> {
  if (file.mimeType === "application/vnd.google-apps.document") {
    const res = await drive.files.export(
      { fileId: file.id, mimeType: "text/plain" },
      { responseType: "text" }
    );
    return { szoveg: String(res.data), pdfBuffer: null };
  }

  const res = await drive.files.get(
    { fileId: file.id, alt: "media" },
    { responseType: "arraybuffer" }
  );
  const buffer = Buffer.from(res.data as ArrayBuffer);

  if (file.mimeType === "application/pdf") {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: buffer });
    try {
      const parsed = await parser.getText();
      return { szoveg: parsed.text, pdfBuffer: buffer };
    } finally {
      await parser.destroy();
    }
  }

  if (EXCEL_MIME_TIPUSOK.has(file.mimeType)) {
    return { szoveg: await excelSzovege(buffer), pdfBuffer: null };
  }

  // Word: a FEJLÉC is kell (2026-10-21, PÁNTYA #330: a megbízó cégneve csak a
  // Word-fejlécben állt, a törzsszövegben csak az aláíró „Pántya Gáborné” —
  // a modell őt vette megbízónak). A fej- és lábléc a szöveg elejére kerül.
  const { default: WordExtractor } = await import("word-extractor");
  const wordDoc = await new WordExtractor().extract(buffer).catch(() => null);
  const fejlec = wordDoc ? [wordDoc.getHeaders({ includeFooters: false }), wordDoc.getFooters()].map((t) => t.trim()).filter(Boolean).join("\n") : "";
  const fejjel = (torzs: string) => (fejlec ? `=== AZ IRAT FEJLÉCE (LEVÉLPAPÍR) ===\n${fejlec}\n=== AZ IRAT SZÖVEGE ===\n${torzs}` : torzs);

  // Régi bináris Word (.doc) — a mammoth csak .docx-et olvas.
  if (file.mimeType === "application/msword") {
    if (!wordDoc) throw new Error("A .doc irat nem olvasható.");
    return { szoveg: fejjel(wordDoc.getBody()), pdfBuffer: null };
  }

  // .docx
  const mammoth = await import("mammoth");
  const parsed = await mammoth.extractRawText({ buffer });
  return { szoveg: fejjel(parsed.value), pdfBuffer: null };
}

/** Egy Drive-fájl bájtjai (a partner-adat kiolvasáshoz, lib/fuvarozas2/partner-javaslat.ts). */
export async function letoltDriveFajlt(fileId: string): Promise<{ buffer: Buffer; mimeType: string | null; nev: string | null }> {
  const drive = driveClient();
  const meta = await drive.files.get({ fileId, fields: "mimeType, name" });
  const res = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  return { buffer: Buffer.from(res.data as ArrayBuffer), mimeType: meta.data.mimeType ?? null, nev: meta.data.name ?? null };
}

function driveViewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

/** A dokumentum_url-ből kinyeri a Drive fájl ID-t — a drive-hianyok pótló körhöz kell újra megtalálni a fájlt. */
function fileIdFromViewUrl(url: string): string | null {
  const m = url.match(/\/file\/d\/([^/]+)\//);
  return m ? m[1] : null;
}

/**
 * Amit a nyelvi modelltől várunk: a közös `KivontFuvar` alak (lásd
 * lib/fuvarozas/import/ellenorzes.ts) + a "ez egyáltalán fuvarmegbízás?"
 * eldöntése. A közös alakot a determinisztikus olvasók is ezt adják vissza,
 * így az ellenőrzés mindkét úton ugyanaz.
 */
type LlmValasz = KivontFuvar & {
  isFuvarmegbizas: boolean;
  // Igaz, ha a megbízás kifejezetten megadja a lerakás napját. Régebbi
  // (mezőt nem ismerő) válasznál hiányzik — lásd lerakasNapMegadva.
  lerakasDatumMegadva?: unknown;
  // A sofőrnek szóló mezők (lib/fuvarozas/sofor-adatok.ts) — nyersen, a
  // soforAdatokKivonatbol tisztítja meg őket.
  megallok?: unknown;
  referencia?: unknown;
  jarmuEloiras?: unknown;
};

const KIVONATOLASI_UTASITAS = `Egy fuvarmegbízás-dokumentum következik: ha PDF, az OLDALAK KÉPE is, a kinyert szöveg mellett — a KÉPET is nézd, mert a fejléc/logó és a táblázat elrendezése gyakran csak ott látszik helyesen (a megbízó cégneve sokszor csak képként van a fejlécben, a szövegben nincs). Ha "=== KÜLDŐ E-MAIL CÍME ===" rész is van, az a megbízás küldője. A szöveg: A szöveget már megtisztítottuk: a nyomtatási ismétléseket összevontuk, és a szerződéses kisbetűs részt levágtuk. Olvasd ki belőle ALAPOSAN az alábbi mezőket, és VÁLASZOLJ KIZÁRÓLAG egyetlen, érvényes JSON objektummal (ne írj mást, ne használj markdown code fence-t):

{
  "isFuvarmegbizas": boolean, // false, ha a szöveg NYILVÁNVALÓAN nem fuvarmegbízás (pl. számla, összesítő táblázat)
  "megrendelo": string|null, // a fuvart kiadó partner (MEGBÍZÓ) cégneve
  "felrako": string|null, // felrakás helye (város vagy teljes cím)
  "felrakasDatum": string|null, // ISO dátum ÉÉÉÉ-HH-NN — a felrakás dátuma
  "lerako": string|null, // lerakás helye; ha több lerakó van, az UTOLSÓ
  "lerakasDatum": string|null, // ISO dátum ÉÉÉÉ-HH-NN — a lerakás (érkezés) dátuma, HA a megbízás megadja; akkor is, ha a felrakás napjával azonos. Ha a megbízáson nincs lerakási nap, null — NE a felrakás dátumát írd be helyette
  "lerakasDatumMegadva": boolean, // true, ha a megbízás KIFEJEZETTEN megadja a lerakás napját (dátummal, vagy pl. "aznapi lerakás", "felrakás napján"); false, ha csak felrakási dátum van, a lerakónál pedig legfeljebb nyitvatartás/fogadási idő (pl. "Hétfő-Péntek 6.00-15.30")
  "aru": string|null, // áru megnevezése
  "mennyiseg": string|null, // mennyiség/súly szövegesen
  "rendszamVagySofor": string|null, // a dokumentumban szereplő jármű rendszáma VAGY sofőr neve, szó szerint
  "fuvardij": number|null, // a fuvardíj SZÁMÉRTÉKE, ezres elválasztó nélkül
  "fuvardijPenznem": "Ft"|"EUR"|null,
  "fizetesiHataridoNap": number|null, // fizetési határidő NAPOKBAN (pl. "60 napos átutalás" -> 60), ne dátum
  "postazasiCim": string|null, // ahová az EREDETI papírokat postázni kell — elsőbbség: kifejezett postázási cím > számlázási cím > székhely
  "pozicioszam": string|null, // a megbízó hivatkozási/pozíció száma
  "megjegyzes": string|null, // bármi egyéb fontos infó egy rövid mondatban, vagy null
  "forrasok": { // FORRÁSMEGJELÖLÉS: honnan vetted — szó szerinti, rövid idézet az iratból (max 80 karakter), vagy null
    "megrendelo": "fejlec"|"szoveg"|"email"|null, // a megrendelőt a KÉPES fejlécből, a szövegből vagy a küldő e-mail címéből vetted
    "felrako": string|null, "lerako": string|null, "felrakasDatum": string|null, "lerakasDatum": string|null, "fuvardij": string|null
  },
  "megallok": [ // MINDEN felrakó és lerakó, útvonal-sorrendben (több lerakónál MIND, nem csak az utolsó)
    {
      "tipus": "felrako"|"lerako",
      "ceg": string|null, // a rakodóhely cégneve (pl. "Huncargo Raktár", "SZERIP Zrt.") — NEM a megbízó, és NEM mi. A KISZOLGÁLTATÓ / árukiszolgáltatás helye a FELRAKÓ cége, az ÁTVEVŐ / áruátvétel helye a LERAKÓ cége — ne cseréld fel; ha az átvevő csak „Száll.szerint” (szállítólevél szerint), a lerakó ceg null
      "cim": string|null, // irányítószám, város, utca házszám — cégnév NÉLKÜL (pl. "3527 Miskolc, Besenyői u. 8.")
      "nap": string|null, // ISO dátum ÉÉÉÉ-HH-NN, ha erre a megállóra meg van adva
      "ido": string|null, // időpont vagy időablak röviden, szó szerint (pl. "8:00-20:00", "15:00-ig", "15 órás időkapu")
      "kontakt": string|null, // a HELYSZÍNEN hívható személy neve és telefonszáma, CSAK ha a megállónál (a „Kontakt:” rovatban) kifejezetten meg van adva — NEM a megbízó ügyintézője, és SOHA nem a MI (Well-Worn Pallet, Budaházi Zoltán) ügyintézőnk a MEGBÍZOTT blokkból; üres „Kontakt:” rovatnál null
      "rakomany": string|null, // ezen a megállón fel- vagy lerakandó áru és mennyiség röviden (pl. "2 t 1.fok Titus", "33 raklap"), ha megállónként meg van adva
      "kod": string|null // az EZEN a megállón kért bejelentkezési / lerakodási / foglalási kód vagy időkapu-szám szó szerint (pl. "Lerakodási kód: HEJ-061026361" -> "HEJ-061026361", "Booking 4471"), egyébként null
    }
  ],
  "referencia": string|null, // a felrakón/kapuban kért szám, ha KÜLÖNBÖZIK a pozíciószámtól (pl. "Ref.: 80066185", "Transporeon 1153460", rakodási szám, ORDER) — egyébként null
  "jarmuEloiras": string|null // a járműre vonatkozó előírás röviden (pl. "Mega autó", "13,6 m ponyvás", "spanifer kell") — egyébként null
}

HA A SZÖVEGBEN "=== A MEGBÍZÁST KÍSÉRŐ E-MAIL SZÖVEGE ===" RÉSZ IS VAN: a
megbízó a megbízás mellé levelet írt. A díj, a hivatkozás, a rendszám, a
fizetési határidő és a postázási cím az IRATBÓL jön. Ha az irat a helyek
helyett csak annyit ír, hogy "e-mailben küldöm" / "részletes adatokat
emailben", akkor a felrakókat, a lerakókat (MIND, a "megallok" tömbbe
egyenként, cégnévvel, címmel, telefonnal, rakománnyal) és a sorrendet a
LEVÉLBŐL vedd; a "felrako" és "lerako" mezőbe ilyenkor az első felrakó és
az utolsó lerakó címe kerüljön, SOHA ne az "e-mailben küldöm" szöveg. Ha a
levél sorrendet javasol, a megállók ebben a sorrendben kövessék egymást.

HÁROM DOLOG, AMIT EZEK A SABLONOK RENDRE ELRONTANAK — figyelj rájuk:

1. A CÍMKE GYAKRAN AZ ÉRTÉK UTÁN ÁLL, mert a PDF hasábokban tördel. Például
   "90 000,00 HUF (+ 27 % ÁFA)  Fuvardíj (nettó):" — itt a fuvardíj 90000.
   Ugyanígy: "R16 / 2546 / 3003  Poz.számunk:" -> pozicioszam = "R16 / 2546 / 3003".
   Mindig nézd meg a címke MINDKÉT oldalát.

2. A MEGBÍZÓ ÉS A MEGBÍZOTT ADATAI EGYMÁS MELLETT vannak
   ("Megbízó adatai: Megbízott adatai:"), és a kiolvasott szövegben egy sorba
   csúsznak. A "Well Worn Pallett Kft" / "WELL-WORN PALLET KFT" MINDIG a
   megbízott (mi vagyunk a fuvarozó) — SOHA nem ő a megrendelő. Ha ezt a
   nevet látod, a MÁSIK cég a megrendelő. A felrakó és a lerakó cég sem
   megrendelő: ők a rakodás helyszínei — a "Felrakóhely: … (Valami Kft.)"
   zárójeles cége a rakodóhely üzemeltetője, NEM a megbízó. A megbízó az a
   cég, amelyik az iratot kiadta: a fejlécben/levélpapíron álló név, az
   e-mail-cím domainje, az "Ügyintéző" munkáltatója. Ha a szöveg elején
   "=== AZ IRAT FEJLÉCE (LEVÉLPAPÍR) ===" rész van, az ott álló cég a
   megbízó. A megrendelő CÉG — soha ne az aláíró / üdvözlő személy nevét
   add vissza (pl. "Üdvözlettel: Kiss Jánosné" NEM megrendelő).

3. A FUVARDÍJ NEM KÖTBÉR. A dokumentumokban sok más pénzösszeg is szerepel:
   kötbér, meghiúsulási kötbér, állásdíj (pl. 210 EUR/nap), késedelmi díj
   (pl. 10.000 Ft/óra), raklap ára (pl. 7.000 Ft/db), kártérítési felső
   határ (pl. 50 000 EUR). EGYIK SEM fuvardíj. A fuvardíj a megbízás
   ellenértéke, jellemzően "Fuvardíj", "Fuvardíj (nettó)", "Fuvar *" vagy
   "Fuvardíj EU-s" megjelöléssel.

HA A SZÖVEGBEN "=== UGYANEZ A TÁBLÁZAT OSZLOPONKÉNT ([betű] = oszlop) ===" RÉSZ
IS VAN (Excel-megbízás): ott minden cella előtt az oszlopa áll, pl. "[A] …" és
"[F] …". A táblázat KÉTHASÁBOS: az egymás alatti, AZONOS betűjelű cellák
tartoznak össze. A megállókat EBBŐL a részből olvasd:
- A "Felrakóhely neve, címe" fejléc ALATTI, vele azonos hasábban álló cím a
  felrakó. Ha a fejléc mellett "Ua." áll, a felrakó UGYANAZ, MINT A FELADÓ: a
  "Feladó neve:" alatti cég a "ceg", az alatta álló cím a "cim", az ott álló
  név és telefonszám a "kontakt".
- A "Rendeltetési hely neve, címe" fejléc hasábjában (ugyanaz a betűjel, vagy
  az attól jobbra eső cellák) álló címek MIND LERAKÓK — soha nem felrakók —,
  fentről lefelé, útvonal-sorrendben; ha több van, mind külön megálló. A cím
  mellett vagy alatta álló név és telefonszám annak a lerakónak a "kontakt"-ja.
- A "Fogadási időpont" rovat (pl. "Hétfő-Péntek 6.00-15.30") a lerakók
  "ido"-ja; ez NEM lerakási nap.
- A rendeltetési hely hasábjában álló megjegyzés (pl. "Hétfőn hívni, hogy kedd
  reggel ott a kocsi!") kerüljön a "megjegyzes" mezőbe, szó szerint.

Csak akkor hagyj mezőt üresen (null), ha tényleg nem található a szövegben — ne találj ki adatot. Ha egy mezőben bizonytalan vagy, a null a JÓ válasz: a hiányzó mezőt ember pótolja, a kitalált adat viszont rossz számlát eredményez.`;

function parseJsonValasz(nyers: string): LlmValasz | null {
  const eleje = nyers.indexOf("{");
  const vege = nyers.lastIndexOf("}");
  if (eleje === -1 || vege === -1 || vege < eleje) return null;
  try {
    return JSON.parse(nyers.slice(eleje, vege + 1)) as LlmValasz;
  } catch {
    return null;
  }
}

async function kivonatolFuvarAdatot(
  szoveg: string,
  opciok: { pdf?: Buffer | null; kuldo?: string | null } = {}
): Promise<LlmValasz | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("Hiányzik az OPENROUTER_API_KEY környezeti változó.");
  }
  // Képes kiolvasás, ingyenes modellekkel (2026-11-17, Budaházi Zoltán:
  // „ingyenes kell”). A régi út csak a PDF szövegrétegét adta egy fizetős
  // modellnek; a csak képként beágyazott fejléc (FERSPED #375) kimaradt, a
  // hasábos táblázat összecsúszott. Fizetős modell itt nem fut: ha egyik
  // ingyenes sem válaszol, hibát dobunk, és a következő szinkron újrapróbálja.
  const modellek = importModellek();
  const kepek = opciok.pdf ? await oldalKepek(opciok.pdf).catch(() => [] as string[]) : [];
  const szovegResz = [
    opciok.kuldo ? `=== KÜLDŐ E-MAIL CÍME ===\n${opciok.kuldo}` : null,
    // A dokumentum (és a kísérő levél) szövege esetlegesen hosszú — 30 000 karakternél vágjuk.
    szoveg.slice(0, 30000),
  ].filter(Boolean).join("\n\n");
  const tartalomResz = kepek.length > 0
    ? [...kepek.map((url) => ({ type: "image_url", image_url: { url } })), { type: "text", text: szovegResz }]
    : szovegResz;

  const hivas = (modell: string) =>
    fetch("https://openrouter.ai/api/v1/chat/completions", {
      // Időkorlát: egy beakadt hívás ne tartsa fel a teljes Drive-szinkront
      // (audit PERF-1). Az ingyenes képolvasó lassabb (40–120 s, esténként
      // több), ezért 180 s; egy irat legrosszabb esetben ~6 percet vár.
      signal: AbortSignal.timeout(180_000),
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modell,
        messages: [
          { role: "system", content: KIVONATOLASI_UTASITAS },
          { role: "user", content: tartalomResz },
        ],
        temperature: 0,
        response_format: { type: "json_object" },
      }),
    });

  // Ideiglenes hibánál (429 / 5xx / időtúllépés) a modellt egyszer újrapróbáljuk, aztán a következő ingyenes jön.
  let res: Response | null = null;
  const hibak: string[] = [];
  for (const modell of modellek) {
    for (const varakozasMs of [0, 3000]) {
      if (varakozasMs) await new Promise((r) => setTimeout(r, varakozasMs));
      try {
        res = await hivas(modell);
      } catch (err) {
        // Időtúllépés / hálózati hiba: ugyanezt a modellt nem várjuk ki még
        // egyszer (az óránkénti szinkron ne álljon percekig), jön a következő.
        hibak.push(`${modell}: ${err instanceof Error ? err.message : "hálózati hiba"}`);
        res = null;
        break;
      }
      if (res.ok) break;
      hibak.push(`${modell}: ${res.status}`);
      if (res.status !== 429 && res.status < 500) break;
    }
    if (res?.ok) break;
  }
  if (!res?.ok) {
    throw new Error(`A megbízás-olvasó (ingyenes) modellek most nem érhetők el — a következő szinkron újrapróbálja. (${hibak.join("; ")})`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const tartalom = data.choices?.[0]?.message?.content;
  if (!tartalom) return null;
  return parseJsonValasz(tartalom);
}

/**
 * A mentendő lerakási nap és az esetleges kifogás (lib/fuvarozas/import/lerakas-nap.ts).
 *
 * "Megadottnak" számít a lerakás napja, ha
 *  - a partner determinisztikus olvasója kiolvasta (a kulcs ott van, a
 *    null érték nála azt jelenti: aznap — lásd ghibli/speditrans/kuehne-nagel),
 *  - a nyelvi modell lerakasDatumMegadva = true-t adott,
 *  - a kiolvasott lerakási nap (a mezőben vagy az utolsó lerakó megállónál)
 *    eltér a felrakásétól — ez csak kiírt dátumból jöhet.
 * A régi, lerakasDatumMegadva nélküli válasznál a null tehát "nincs megadva".
 * A távolságot csak a hiányzó esetben becsüljük (geokód-gyorsítótár), hiba esetén nélküle.
 */
async function lerakasNapDontes(
  kivont: KivontFuvar,
  llm: LlmValasz,
  nyersDeterminisztikus: Partial<KivontFuvar>,
  soforAdatok: SoforAdatok,
  felrakoMezo: string | null,
  lerakoMezo: string
): Promise<LerakasNapDontes> {
  const felrakasDatum = kivont.felrakasDatum!;
  const utolsoLerako = [...soforAdatok.megallok].reverse().find((m) => m.tipus === "lerako");
  const megalloNap = utolsoLerako?.nap && /^\d{4}-\d{2}-\d{2}$/.test(utolsoLerako.nap) ? utolsoLerako.nap : null;
  const lerakasDatum = kivont.lerakasDatum ?? (megalloNap && megalloNap !== felrakasDatum ? megalloNap : null);
  const megadva =
    "lerakasDatum" in nyersDeterminisztikus ||
    llm.lerakasDatumMegadva === true ||
    (!!lerakasDatum && lerakasDatum !== felrakasDatum);
  let tavKm: number | null = null;
  if (!megadva) {
    const honnan = bontsMegallokra(felrakoMezo)[0];
    const hova = bontsMegallokra(lerakoMezo).at(-1);
    if (honnan && hova) tavKm = await becsultTavolsag()(honnan, hova).catch(() => null);
  }
  const felrakasIdo = [...soforAdatok.megallok].reverse().find((m) => m.tipus === "felrako")?.ido ?? null;
  return dontsLerakasNapot({ felrakasDatum, lerakasDatum, megadva, tavKm, felrakasIdo });
}

/**
 * A kivont "rendszamVagySofor" szöveg alapján megkeresi a hozzá tartozó saját
 * jármű kanonikus címkéjét, ha van egyezés. A megbízók a vontató és a
 * pótkocsi rendszámát együtt írják ("NMZ492/XZV926", "AOPU-427 AOTY-474"),
 * ezért nem az egész szöveget, hanem a benne lévő rendszámokat egyenként
 * illesztjük — lásd findJarmuInSzoveg.
 */
function resolveJarmuMezo(rendszamVagySofor: string | null): string | undefined {
  const jarmu = findJarmuInSzoveg(rendszamVagySofor);
  return jarmu ? jarmuLabel(jarmu) : undefined;
}

/**
 * Tartalék, ha a modell nem adta vissza a rendszámot: a saját kocsink
 * rendszáma az irat szövegében (EUCARGO, 2026-09-25: „Rendszám:
 * NMZ-492,XZV-926”, a sor mégis kocsi nélkül maradt). Csak a rendszám-alakú
 * darabokat nézzük — a sofőrnév-keresés a teljes szövegen félrevinne.
 */
function resolveJarmuRendszamokbol(szoveg: string | null): string | undefined {
  const rendszamok = (szoveg ?? "").toUpperCase().match(/\b[A-Z]{3,4}[-\s]?\d{3}\b/g);
  return rendszamok ? resolveJarmuMezo(rendszamok.join(" ")) : undefined;
}

/** A csatolmányhoz tartozó levél szövege, ha a Gmail-figyelő beküldte (fuvar_level.torzs). */
async function kiseroLevelSzovege(driveFileId: string): Promise<string | null> {
  const [sor] = await query<{ torzs: string }>(
    `select torzs from fuvar_level where drive_file_id = $1 and torzs is not null and torzs <> '' order by erkezett desc limit 1`,
    [driveFileId]
  );
  return sor?.torzs ?? null;
}

/** A megbízást hozó levél küldője (a megbízó azonosításához, ha a fejléc nem olvasható). */
async function kuldoCime(driveFileId: string): Promise<string | null> {
  const [sor] = await query<{ felado: string }>(
    `select felado from fuvar_level where drive_file_id = $1 order by erkezett desc limit 1`,
    [driveFileId]
  );
  return sor?.felado ?? null;
}

const LEVEL_ELVALASZTO = "\n\n=== A MEGBÍZÁST KÍSÉRŐ E-MAIL SZÖVEGE ===\n";

/** „e-mailben küldöm” típusú hely-helyettesítő — ilyen szöveg nem lehet felrakó/lerakó. */
const EMAIL_HELYETTESITO = /e-?mail/i;

/**
 * Az LLM válasza a "fuvardijPenznem" mezőre a kérés ellenére sem mindig
 * pontosan "Ft"/"EUR" (pl. a dokumentumban szereplő "HUF" felirat szó
 * szerint visszaköszönhet) — a fuvar_megbizasok tábla `check
 * (fuvardij_penznem in ('Ft', 'EUR'))` megkötése viszont pontos egyezést
 * követel, egyébként az INSERT/UPDATE elszáll. Itt normalizáljuk a
 * lehetséges változatokat, mielőtt bármelyik DB-hívásba kerülne.
 */
function normalizaltFuvardijPenznem(nyers: string | null | undefined): FuvardijPenznem | undefined {
  if (!nyers) return undefined;
  const n = nyers.trim().toLowerCase();
  if (n === "eur" || n === "euro" || n === "€") return "EUR";
  if (n === "ft" || n === "huf" || n === "forint") return "Ft";
  return undefined;
}

async function ismertDokumentumUrlak(): Promise<Set<string>> {
  const sorok = await query<{ dokumentum_url: string }>(
    `select dokumentum_url from fuvar_megbizasok where dokumentum_url is not null`
  );
  return new Set(sorok.map((s) => s.dokumentum_url));
}

/**
 * Új fuvarmegbízás-fájlok felvitele.
 *
 * A feldolgozás útja minden fájlra ugyanaz, és MINDEN lépés nyomot hagy a
 * fuvar_import_naplo táblában:
 *
 *   1. szöveg kinyerése (pdf-parse / mammoth / Docs-export)
 *   2. NORMALIZÁLÁS — a vastagítás-utánzó négyszeres ismétlések összevonása
 *   3. PARTNER-FELISMERÉS ujjlenyomatból -> innentől a megrendelő TÉNY, nem tipp
 *   4. a szerződéses kisbetűs rész levágása (csali kötbér-összegek nélkül)
 *   5. kiolvasás: Duvenbecknél determinisztikus értelmező, egyébként nyelvi modell
 *   6. ELLENŐRZÉS -> verdikt; az elutasított iratból NEM lesz sor
 *   7. naplózás — akkor is, ha nem lett sor
 */
async function ujFajlokFeldolgozasa(
  drive: ReturnType<typeof driveClient>,
  hibak: string[]
): Promise<{
  ujFuvarok: number;
  vizsgaltFajlok: number;
  osszefuzottDokumentumok: number;
  levaltottRegiSorok: number;
  elutasitottIratok: number;
  figyelmeztetesek: string[];
}> {
  const [fajlok, ismertUrlak, ismertFileIdk, ujUtonKeszek, naplozottak, nemMegbizasok] = await Promise.all([
    listazDriveFajlok(drive),
    ismertDokumentumUrlak(),
    ismertDriveFileIdk(),
    ujUtonFeldolgozottFileIdk(),
    nyersSzoveggelNaplozottFileIdk(),
    nemMegbizasnakNaplozottFileIdk(),
  ]);
  let ujFuvarok = 0;
  let osszefuzottDokumentumok = 0;
  let levaltottRegiSorok = 0;
  let elutasitottIratok = 0;
  const figyelmeztetesek: string[] = [];
  // A körben feldolgozott Duvenbeck-iratok — a kör végén nézzük meg, teljes-e
  // a páruk (lásd hianyzoDuvenbeckParja), nem az érkezésükkor.
  const duvenbeckIratok: { fajlnev: string; fuvarId: string; naplo: Parameters<typeof rogzitNaplot>[0] }[] = [];

  for (const file of fajlok) {
    const url = driveViewUrl(file.id);
    // A fájl-ID a megbízhatóbb jel: egy meglévő fuvarhoz CSATOLT dokumentum
    // (pl. a megbízás rakománylistája) nem a fuvar dokumentum_url-je, de
    // ettől még fel van dolgozva — a fuvar_dokumentumok tábla tudja.
    const regiUtonIsmert = ismertUrlak.has(url) || ismertFileIdk.has(file.id);
    const duvenbeckUjrafeldolgozando = DUVENBECK_FAJLNEV.test(file.name) && !ujUtonKeszek.has(file.id);
    // A napló nyers szövegét fájlonként EGYSZER töltjük fel; utána a már
    // ismert fájlokat újra átugorjuk, tehát ez nem óránkénti letöltés.
    const naploraVar = !naplozottak.has(file.id);
    if (regiUtonIsmert && !duvenbeckUjrafeldolgozando && !naploraVar) continue;
    // A mappába tévedt, nem megbízás táblázatot (kimutatás, lista) egyszer
    // nézzük meg; utána minden körben csendben átugorjuk.
    if (EXCEL_MIME_TIPUSOK.has(file.mimeType) && nemMegbizasok.has(file.id)) continue;

    try {
      const { szoveg: nyersSzoveg, pdfBuffer } = await fajlSzovege(drive, file);
      const normalizalt = normalizaltSzoveg(nyersSzoveg);
      const partner = felismerPartner(normalizalt);
      const naploAlap = {
        driveFileId: file.id,
        fajlnev: file.name,
        dokumentumUrl: url,
        partnerKod: partner?.kod ?? null,
        nyersSzoveg,
      };

      if (!normalizalt.trim()) {
        // Beszkennelt, szövegréteg nélküli PDF. Eddig ez csendben kimaradt;
        // mostantól látszik, hogy van egy irat, amit a gép nem tud elolvasni.
        await rogzitNaplot({
          ...naploAlap,
          olvaso: null,
          verdikt: "hiba",
          kifogasok: ["A fájlból nem jött ki szöveg — valószínűleg beszkennelt kép, kézi rögzítés kell."],
          fuvarId: null,
        });
        continue;
      }

      // Excel: olcsó előszűrő a nyelvi modell előtt — ami nem megbízásnak
      // látszik, abból se fuvar, se figyelmeztetés nem lesz.
      if (EXCEL_MIME_TIPUSOK.has(file.mimeType) && !excelMegbizasnakLatszik(nyersSzoveg)) {
        await rogzitNaplot({
          ...naploAlap,
          olvaso: null,
          verdikt: "nem_megbizas",
          kifogasok: ["Excel-táblázat, de nem fuvarmegbízásnak látszik — kihagyva."],
          fuvarId: null,
        });
        continue;
      }

      // --- Duvenbeck: determinisztikus út, nyelvi modell nélkül ---
      const duvenbeck = await mentDuvenbeckDokumentumot(nyersSzoveg, {
        id: file.id,
        name: file.name,
        url,
      });
      if (duvenbeck) {
        if (duvenbeck.statusz === "uj") ujFuvarok++;
        else if (duvenbeck.statusz === "osszefuzve") osszefuzottDokumentumok++;
        levaltottRegiSorok += duvenbeck.levaltottSorok;
        const kifogasok = [
          ...duvenbeck.szamlazottRegiSorok.map(
            (szamla) => `Ehhez a fuvarhoz már van kiállított számla (${szamla}) — nem vettük fel újra, nézd át kézzel.`
          ),
          ...duvenbeck.kifogasok,
        ];
        for (const kifogas of kifogasok) figyelmeztetesek.push(`${file.name}: ${kifogas}`);
        const duvenbeckNaplo = {
          ...naploAlap,
          partnerKod: partner?.kod ?? "duvenbeck",
          olvaso: "duvenbeck" as const,
          verdikt: kifogasok.length > 0 ? ("ellenorizendo" as const) : ("biztos" as const),
          kifogasok,
          fuvarId: duvenbeck.fuvarId,
        };
        await rogzitNaplot(duvenbeckNaplo);
        duvenbeckIratok.push({ fajlnev: file.name, fuvarId: duvenbeck.fuvarId, naplo: duvenbeckNaplo });
        continue;
      }

      // --- Már ismert, nem Duvenbeck irat: csak a naplót töltjük fel ---
      // Újra NEM adjuk oda a nyelvi modellnek: abból csak duplikált sor lenne.
      if (regiUtonIsmert) {
        await rogzitNaplot({
          ...naploAlap,
          olvaso: null,
          verdikt: "regi_import",
          kifogasok: [
            "Ez az irat még a napló bevezetése előtt került be, ezért a rendszer nem tudja, mit olvasott ki belőle. A hozzá tartozó sort érdemes egyszer átnézni.",
          ],
          fuvarId: null,
        });
        continue;
      }

      // --- Ugyanaz az irat még egyszer, más Drive-azonosítóval ---
      // A mappába kétszer feltöltött fájl (élesben: 26-3289.pdf, 26-3553.pdf
      // kétszer) eddig két sort adott, mert a nem-Duvenbeck iratnak nincs
      // azonossági kulcsa. A nyers szöveg viszont szó szerint azonos: a
      // második példányt a meglévő fuvarhoz csatoljuk, új sor nem lesz.
      const masodpeldany = await azonosSzoveguIsmertIrat(file.id, nyersSzoveg);
      if (masodpeldany) {
        await csatolIratotFuvarhoz(masodpeldany.fuvarId, { id: file.id, name: file.name, url });
        osszefuzottDokumentumok++;
        await rogzitNaplot({
          ...naploAlap,
          olvaso: null,
          verdikt: "duplikatum",
          kifogasok: [
            `Ugyanez az irat már be van olvasva (${masodpeldany.fajlnev ?? masodpeldany.driveFileId}) — a meglévő fuvarhoz csatoltuk, új sor nem keletkezett.`,
          ],
          fuvarId: masodpeldany.fuvarId,
        });
        continue;
      }

      // --- Nyelvi modell a MEGTISZTÍTOTT törzsszövegen ---
      const torzs = torzsSzoveg(normalizalt, partner?.torzsVege ?? []);
      // A megbízó a helyeket néha a kísérő levélben adja meg ("részletes
      // felrakási adatokat emailben küldöm") — a levél szövege a modellhez megy.
      const kiseroLevel = await kiseroLevelSzovege(file.id);
      const llm = await kivonatolFuvarAdatot(kiseroLevel ? torzs + LEVEL_ELVALASZTO + kiseroLevel : torzs, {
        pdf: pdfBuffer,
        kuldo: await kuldoCime(file.id),
      });
      if (!llm || !llm.isFuvarmegbizas) {
        await rogzitNaplot({
          ...naploAlap,
          olvaso: "llm",
          verdikt: "nem_megbizas",
          kifogasok: llm ? [] : ["A nyelvi modell nem adott értelmezhető választ."],
          fuvarId: null,
        });
        continue;
      }

      // A partner sablonjából determinisztikusan olvasható mezők (pl. a
      // SpediTrans kéthasábos felrakó/lerakó táblája, lásd
      // lib/fuvarozas/import/speditrans.ts) felülírják a modell tippjét —
      // csak a ténylegesen kiolvasott (nem null) értékek.
      // Minden PDF-nél: a sofőr-adatok címkés időpontjai is a pozícióból jönnek (sofor-adatok.ts).
      const elemek = pdfBuffer ? await pdfSzovegElemek(pdfBuffer).catch(() => null) : null;
      const nyersDeterminisztikus = partner?.kivon?.(nyersSzoveg, elemek) ?? {};
      const determinisztikus = Object.fromEntries(
        Object.entries(nyersDeterminisztikus).filter(([, v]) => v !== null && v !== undefined)
      ) as Partial<KivontFuvar>;
      const kivont: KivontFuvar = {
        ...llm,
        ...determinisztikus,
        // Ha az irat ismert partner sablonja, a megrendelő NEM TIPP: a
        // partner hivatalos nevét írjuk be. Ez zárja ki véglegesen, hogy a
        // hasábos fejlécből minket (vagy egy felrakó céget) olvasson
        // megrendelőnek — lásd lib/fuvarozas/import/partnerek.ts.
        megrendelo: partner ? partner.nev : llm.megrendelo,
        // Csupasz e-mail-cím nem postai cím (2026-10-07, Lösung Trans #293:
        // a „POD: pod@loesung-trans.hu” sorból ide került).
        postazasiCim: (llm.postazasiCim && !/^\S+@\S+$/.test(llm.postazasiCim.trim()) ? llm.postazasiCim : null) || partner?.postazasiCim || null,
        fizetesiHataridoNap: llm.fizetesiHataridoNap ?? partner?.fizetesiHataridoNap ?? null,
      };

      // Az iratban CÍMKÉVEL megadott felrakási/kiszolgáltatási nap felülírja a
      // modell tippjét a megbízás fő dátumain is — eddig csak a sofőr-adatok
      // megállóin (sofor-adatok.ts). Flott-Trans #2026/01428 (2026-10-26): az
      // irat szerint felrakás 10.26., lerakás 10.27., a modell felcserélte, és
      // a fuvar a sofőr telefonjáról is eltűnt. A partner determinisztikus
      // olvasója (ha van) továbbra is elsőbbséget élvez.
      const cimkes = cimkesIdopontokIratbol(nyersSzoveg, elemek);
      if (cimkes.felrako && !determinisztikus.felrakasDatum) kivont.felrakasDatum = cimkes.felrako.nap;
      if (cimkes.lerako && !("lerakasDatum" in nyersDeterminisztikus)) {
        kivont.lerakasDatum = cimkes.lerako.nap;
        llm.lerakasDatumMegadva = true;
      }

      // A pénznemet MÁR az ellenőrzés előtt normalizáljuk: az LLM "HUF"-ot is
      // adhat, és a fuvardíj-sáv táblában (ellenorzes.ts) csak "Ft"/"EUR" van —
      // a nyers érték "Cannot read properties of undefined (reading 'min')"
      // hibával buktatta el a fájlt minden szinkronban (02215-2026.pdf, 2026-09-17).
      kivont.fuvardijPenznem = normalizaltFuvardijPenznem(kivont.fuvardijPenznem) ?? null;
      const ellenorzes = ellenorizKivontFuvart(kivont, !!partner, new Date(), !!partner?.nincsHivatkozas);
      let { verdikt } = ellenorzes;
      const kifogasok = [...ellenorzes.kifogasok];
      // Forrás-ellenőrzés (2026-11-17): a modell által adott fel-/lerakó és díj
      // tényleg benne van-e az iratban (vagy a kísérő levélben). Ami nincs,
      // az nem csendben megy be: a sor ellenőrzésre kerül, a kifogással.
      const gyanu = importGyanu(
        {
          felrako: determinisztikus.felrako ? null : kivont.felrako,
          lerako: determinisztikus.lerako ? null : kivont.lerako,
          fuvardij: determinisztikus.fuvardij != null ? null : kivont.fuvardij,
        },
        nyersSzoveg + "\n" + (kiseroLevel ?? "")
      );
      if (gyanu.length > 0) {
        kifogasok.push(...gyanu.map((g) => `Ellenőrizd: ${g}.`));
        if (verdikt === "biztos") verdikt = "ellenorizendo";
      }
      if (EMAIL_HELYETTESITO.test(kivont.felrako ?? "") || EMAIL_HELYETTESITO.test(kivont.lerako ?? "")) {
        kifogasok.push("A felrakó/lerakó helyén csak „e-mailben küldöm” áll — a kísérő levél még nem érkezett meg; amint megjön, a rendszer újraolvassa.");
        if (verdikt === "biztos") verdikt = "ellenorizendo";
      }
      if (verdikt === "elutasitva") {
        // Inkább ne legyen sor, mint rossz sor: egy hiányos irat csendben
        // felvitt fuvarja eddig számlázásig eljutott.
        elutasitottIratok++;
        await rogzitNaplot({ ...naploAlap, olvaso: "llm", verdikt, kifogasok, fuvarId: null });
        figyelmeztetesek.push(`${file.name}: nem vittük fel — ${kifogasok.join(" ")}`);
        continue;
      }

      // --- Ugyanaz a megbízás újraküldve, nem betűre azonos szöveggel (duplikatum.ts) ---
      // Új sor helyett a meglévő fuvarhoz csatoljuk, és szólunk: ha az újraküldés
      // módosítást hozott, azt embernek kell átvezetnie.
      const azonosFuvarId = await azonosHivatkozasuFuvar({
        megrendelo: kivont.megrendelo,
        pozicioszam: kivont.pozicioszam,
        datum: kivont.felrakasDatum,
      });
      if (azonosFuvarId) {
        await csatolIratotFuvarhoz(azonosFuvarId, { id: file.id, name: file.name, url });
        osszefuzottDokumentumok++;
        const uzenet = `Ugyanilyen megbízó, hivatkozás (${kivont.pozicioszam}) és felrakási nap már van a #${azonosFuvarId} fuvarnál — hozzá csatoltuk, új sor nem keletkezett. Ha az irat módosítást hoz, vezesd át kézzel.`;
        figyelmeztetesek.push(`${file.name}: ${uzenet}`);
        await rogzitNaplot({ ...naploAlap, olvaso: "llm", verdikt: "duplikatum", kifogasok: [uzenet], fuvarId: azonosFuvarId });
        continue;
      }

      // A sofőrnek szóló adatok (sofor-adatok.ts). Több lerakónál MIND a
      // lerakó bekerül a lerako mezőbe — de csak ha a lerakót nem a partner
      // determinisztikus olvasója adta, mert az megbízhatóbb a modellnél.
      const soforAdatok = soforAdatokKivonatbol(llm, nyersSzoveg, elemek);
      // Egy fel-/lerakónál, ha a modell a „felrako”/„lerako” mezőbe csak a
      // rakodóhely NEVÉT tette (szám nélkül), a megálló teljes címét vesszük
      // (#330: „Kurucz kertészeti Áruház” → „4030 Debrecen, Olajfa u. 1.”).
      const egyetlenCim = (tipus: "felrako" | "lerako", mezo: string | null | undefined) => {
        if (/\d/.test(mezo ?? "")) return null;
        const m = soforAdatok.megallok.filter((x) => x.tipus === tipus);
        return m.length === 1 && m[0].cim && /\d/.test(m[0].cim) ? m[0].cim : null;
      };
      const lerakoMezo = (determinisztikus.lerako ? null : osszesLerakoCime(soforAdatok) ?? egyetlenCim("lerako", kivont.lerako)) ?? kivont.lerako!;
      const felrakoMezo = (determinisztikus.felrako ? null : osszesFelrakoCime(soforAdatok) ?? egyetlenCim("felrako", kivont.felrako)) ?? kivont.felrako;

      // A lerakás napja: "meg van adva (akár aznap)" vs. "nincs a megbízáson".
      // Az utóbbit eddig csendben aznapinak vettük (Endo-Star #300/#301,
      // 2026-10-06) — most javaslatot teszünk, és a sor ellenőrzésre megy.
      // Excel-sablon „Ua.” felrakóval: a feladó települése legyen a felrakóban (2026-12-05, Endo-Star #453/#468).
      const uaKifogas = EXCEL_MIME_TIPUSOK.has(file.mimeType) ? excelUaKifogas(nyersSzoveg, felrakoMezo) : null;
      if (uaKifogas) {
        kifogasok.push(uaKifogas);
        if (verdikt === "biztos") verdikt = "ellenorizendo";
      }
      const lerakasNap = await lerakasNapDontes(kivont, llm, nyersDeterminisztikus, soforAdatok, felrakoMezo, lerakoMezo);
      if (lerakasNap.kifogas) {
        kifogasok.push(lerakasNap.kifogas);
        if (verdikt === "biztos") verdikt = "ellenorizendo";
      }

      const fuvarId = await letrehoz({
        tipus: "sajat",
        datum: kivont.felrakasDatum!,
        lerako: lerakoMezo,
        felrako: felrakoMezo || undefined,
        megrendelo: kivont.megrendelo || undefined,
        aru: kivont.aru || undefined,
        mennyiseg: kivont.mennyiseg || undefined,
        jarmu: resolveJarmuMezo(kivont.rendszamVagySofor) ?? resolveJarmuRendszamokbol(nyersSzoveg),
        sofor: kivont.rendszamVagySofor || undefined,
        fuvardij: kivont.fuvardij ?? undefined,
        fuvardijPenznem: normalizaltFuvardijPenznem(kivont.fuvardijPenznem),
        fizetesiHataridoNap: kivont.fizetesiHataridoNap ?? undefined,
        postazasiCim: kivont.postazasiCim || undefined,
        pozicioszam: kivont.pozicioszam || undefined,
        // A tudottan hivatkozás nélküli partnernél (pl. Hajdúspedíció) a
        // "nincs ilyen" jelölés eleve be van pipálva, nem kell kézzel.
        pozicioszamNincs: !kivont.pozicioszam && !!partner?.nincsHivatkozas,
        megjegyzes: kivont.megjegyzes || undefined,
        lerakasDatum: lerakasNap.lerakasDatum || undefined,
        dokumentumUrl: url,
        driveFileId: file.id,
        forras: "pdf_import",
        ellenorzott: false,
      });
      if (fuvarId) {
        ujFuvarok++;
        // Az irat a fuvar iratai közé is — a sofőr "Megbízás PDF" gombja onnan nyitja.
        await csatolIratotFuvarhoz(fuvarId, { id: file.id, name: file.name, url }, "megbizas").catch((err) => {
          hibak.push(`${file.name}: az irat csatolása nem sikerült — ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
        });
        if (kiseroLevel) await query(`update fuvar_megbizasok set level_kiegeszitve_at = now() where id = $1`, [fuvarId]);
        // Mit olvasott ki a gép, és mi igazolt belőle (a Rendszer lap
        // „Kiolvasási hibák” csempéje ehhez méri a kézi javításokat: az
        // iratban igazolt dátum átírása tervmódosítás, nem olvasási hiba).
        await query(
          `insert into fuvar_megbizas_esemeny (megbizas_id, esemeny, forras, reszletek) values ($1, 'importalva', 'import', $2)`,
          [fuvarId, JSON.stringify({
            kiolvasott: { datum: kivont.felrakasDatum, lerakasDatum: lerakasNap.lerakasDatum ?? null, felrako: felrakoMezo, lerako: lerakoMezo, megrendelo: kivont.megrendelo, fuvardij: kivont.fuvardij },
            igazolt: kiolvasottIgazolas({ datum: kivont.felrakasDatum, lerakasDatum: lerakasNap.lerakasDatum ?? null }, nyersSzoveg + "\n" + (kiseroLevel ?? "")),
            gyanu,
            kepes: !!pdfBuffer,
          })]
        ).catch(() => { /* a napló írása a felvett megbízást nem buktathatja el */ });
        await mentsSoforAdatokat(fuvarId, soforAdatok).catch((err) => {
          // A sofőr-adat kiegészítés — a felvett megbízást nem buktathatja el.
          hibak.push(`${file.name}: a sofőr-adatok mentése nem sikerült — ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
        });
      }
      await rogzitNaplot({
        ...naploAlap,
        olvaso: "llm",
        verdikt,
        kifogasok: fuvarId
          ? kifogasok
          : [...kifogasok, "Ezt a dokumentumot már felvittük korábban — nem keletkezett új sor."],
        fuvarId,
      });
    } catch (err) {
      const uzenet = err instanceof Error ? err.message : "ismeretlen hiba";
      hibak.push(`${file.name}: ${uzenet}`);
      await rogzitNaplot({
        driveFileId: file.id,
        fajlnev: file.name,
        dokumentumUrl: url,
        partnerKod: null,
        olvaso: null,
        verdikt: "hiba",
        kifogasok: [uzenet],
        fuvarId: null,
        nyersSzoveg: null,
      }).catch(() => {
        /* a napló írása soha ne döntse el a szinkront */
      });
    }
  }

  // --- Duvenbeck: teljes-e a pár? ---
  // A kör végén, mert a megbízás és a rakománylista ugyanabban a körben jön:
  // az elsőnél még hiányozna a második. Ha a kör után is csak az egyik irat
  // van meg, a napló és a figyelmeztetés jelzi — a cím (rakománylista
  // nélkül) vagy az ár (megbízás nélkül) addig a gyengébb forrásból való.
  const mostVizsgalt = new Set<string>();
  for (const irat of duvenbeckIratok) {
    if (mostVizsgalt.has(irat.fuvarId)) continue;
    mostVizsgalt.add(irat.fuvarId);
    try {
      const hianyzik = await hianyzoDuvenbeckParja(irat.fuvarId);
      if (!hianyzik) continue;
      const uzenet =
        hianyzik === "rakomanylista"
          ? "A Duvenbeck párban küldi az iratokat: a rakománylista (FRALI…) még nem érkezett meg, a cím a megbízás hasábos szövegéből való — cégnév nélkül."
          : "A Duvenbeck párban küldi az iratokat: a megbízás (TA…) még nem érkezett meg, ezért nincs ár és számlázási cím.";
      figyelmeztetesek.push(`${irat.fajlnev}: ${uzenet}`);
      await rogzitNaplot({
        ...irat.naplo,
        verdikt: "ellenorizendo",
        kifogasok: [...irat.naplo.kifogasok, uzenet],
        // A nyers szöveget az első írás már eltárolta; itt megmarad.
        nyersSzoveg: null,
      });
    } catch (err) {
      hibak.push(`${irat.fajlnev}: a pár ellenőrzése nem sikerült — ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }

  // Új vagy módosult sor után a sofőr app / GPS lap idővonala azonnal friss legyen.
  if (ujFuvarok > 0 || osszefuzottDokumentumok > 0 || levaltottRegiSorok > 0) toroljIdovonalCachet();
  return {
    ujFuvarok,
    vizsgaltFajlok: fajlok.length,
    osszefuzottDokumentumok,
    levaltottRegiSorok,
    elutasitottIratok,
    figyelmeztetesek,
  };
}

/** A korábban felvitt, de hiányos sorok pótlása — az /api/fuvarozas/drive-hianyok + drive-frissites páros eddig végzett lépése. */
async function hianyokPotlasa(drive: ReturnType<typeof driveClient>, hibak: string[]): Promise<number> {
  const hianyosSorok = await query<{
    id: string;
    dokumentum_url: string;
    hianyzik_fuvardij: boolean;
    hianyzik_fizetesi_hatarido: boolean;
    hianyzik_postazasi_cim: boolean;
  }>(
    `select id::text, dokumentum_url,
       (fuvardij is null) as hianyzik_fuvardij,
       (fizetesi_hatarido_nap is null) as hianyzik_fizetesi_hatarido,
       (postazasi_cim is null or trim(postazasi_cim) = '') as hianyzik_postazasi_cim
     from fuvar_megbizasok
     where tipus = 'sajat' and statusz <> 'torolt'
       and dokumentum_url is not null
       -- A reise_id-s (Duvenbeck) sorokat determinisztikusan olvastuk ki, a
       -- nyelvi modell nem tud hozzátenni. Kihagyásuk nélkül minden órában
       -- elvinnék az itteni 5 helyet a valóban hiányos sorok elől.
       and reise_id is null
       and (fuvardij is null or fizetesi_hatarido_nap is null
            or postazasi_cim is null or trim(postazasi_cim) = '')
     order by id desc
     limit ${MAX_POTLAS_SORONKENT}`
  );

  let potoltSorok = 0;
  for (const sor of hianyosSorok) {
    const fileId = fileIdFromViewUrl(sor.dokumentum_url);
    if (!fileId) continue;
    try {
      const meta = await drive.files.get({ fileId, fields: "id, name, mimeType" });
      if (!meta.data.mimeType) continue;
      const { szoveg } = await fajlSzovege(drive, {
        id: fileId,
        name: meta.data.name ?? sor.dokumentum_url,
        mimeType: meta.data.mimeType,
      });
      const kivont = await kivonatolFuvarAdatot(szoveg);
      if (!kivont) continue;
      let valamitPotoltunk = false;
      if (sor.hianyzik_fuvardij && kivont.fuvardij != null) {
        await setFuvarFuvardij(sor.id, kivont.fuvardij, normalizaltFuvardijPenznem(kivont.fuvardijPenznem));
        valamitPotoltunk = true;
      }
      if (sor.hianyzik_fizetesi_hatarido && kivont.fizetesiHataridoNap != null) {
        await setFuvarFizetesiHatarido(sor.id, kivont.fizetesiHataridoNap);
        valamitPotoltunk = true;
      }
      if (sor.hianyzik_postazasi_cim && kivont.postazasiCim) {
        await setFuvarPostazasiCim(sor.id, kivont.postazasiCim);
        valamitPotoltunk = true;
      }
      if (valamitPotoltunk) potoltSorok++;
    } catch (err) {
      hibak.push(`pótlás (${sor.id}): ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }
  return potoltSorok;
}

/** A sofőrnek szóló adatok mentése egy megbízás-sorra (lásd sofor-adatok.ts). */
async function mentsSoforAdatokat(fuvarId: string, adatok: SoforAdatok): Promise<void> {
  const van = vanSoforAdat(adatok);
  await query(
    `update fuvar_megbizasok
        set megallo_reszletek = $2::jsonb,
            referencia = $3,
            jarmu_eloiras = $4,
            sofor_adatok_at = now()
      where id = $1`,
    [fuvarId, van ? JSON.stringify(adatok.megallok) : null, adatok.referencia, adatok.jarmuEloiras]
  );
}

/**
 * A már felvett megbízás újraolvasása a kísérő levéllel (EUCARGO #281,
 * 2026-09-25: a PDF-ben a helyek helyén „részletes adatokat emailben
 * küldöm” állt, a 4 felrakó és 10 lerakó a levélben volt). Akkor fut, ha a
 * Gmail-figyelő a levél szövegét a csatolmány UTÁN küldte be. Csak olyan
 * soron, amelynek egyik megállóját sem érintette még sofőr vagy GPS — a
 * megállók sorszámához kötött jelölések nem csúszhatnak el.
 */
async function levelSzovegPotlasa(hibak: string[]): Promise<number> {
  const sorok = await query<{ fuvar_id: string; nyers_szoveg: string; torzs: string; jarmu: string | null }>(
    `select distinct on (m.id) m.id::text as fuvar_id, n.nyers_szoveg, l.torzs, m.jarmu
       from fuvar_level l
       join fuvar_import_naplo n on n.drive_file_id = l.drive_file_id
       join fuvar_megbizasok m on m.id = n.fuvar_id
      where l.torzs is not null and l.torzs <> '' and n.nyers_szoveg is not null
        and m.level_kiegeszitve_at is null and m.torolt_at is null and m.statusz <> 'torolt'
        and not coalesce(m.teljesitve, false)
        -- Kiszámlázott / postázott fuvarhoz nem nyúlunk: a szkriptcsere után
        -- (2026-09-25) a régi levelek szövege is beérkezett, és régi, lezárt
        -- sorokat (#151, #152) írt át.
        and coalesce(m.szamla_szam, '') = '' and not coalesce(m.postazva, false)
        and coalesce(m.allapot, '') not in ('szamlazva', 'email_elment', 'postazva', 'lezart')
        and not exists (select 1 from fuvar_megallok a where a.megbizas_id = m.id and (a.sofor_kesz_at is not null or a.sofor_megerkezett_at is not null))
        and not exists (select 1 from fuvar_megallok g where g.megbizas_id = m.id and
          (g.gps_erkezes is not null or g.sofor_kesz_at is not null or g.sofor_megerkezett_at is not null or g.varakozas_kezdete is not null))
      order by m.id, l.erkezett desc
      limit 3`
  );
  let db = 0;
  for (const sor of sorok) {
    try {
      const normalizalt = normalizaltSzoveg(sor.nyers_szoveg);
      const partner = felismerPartner(normalizalt);
      const torzs = torzsSzoveg(normalizalt, partner?.torzsVege ?? []);
      const llm = await kivonatolFuvarAdatot(torzs + LEVEL_ELVALASZTO + sor.torzs);
      if (llm) {
        const adatok = soforAdatokKivonatbol(llm, sor.nyers_szoveg);
        const tiszta = (v: string | null | undefined) => (v && !EMAIL_HELYETTESITO.test(v) ? v : null);
        const felrako = osszesFelrakoCime(adatok) ?? tiszta(llm.felrako);
        const lerako = osszesLerakoCime(adatok) ?? tiszta(llm.lerako);
        const jarmu = sor.jarmu?.trim() ? null : resolveJarmuMezo(llm.rendszamVagySofor) ?? resolveJarmuRendszamokbol(sor.nyers_szoveg) ?? null;
        await query(
          `update fuvar_megbizasok
              set felrako = coalesce($2, felrako), lerako = coalesce($3, lerako),
                  jarmu = coalesce(nullif(jarmu, ''), $4), jarmu_id = case when $4::text is not null and coalesce(jarmu, '') = '' then null else jarmu_id end,
                  aru = coalesce(nullif(aru, ''), $5), mennyiseg = coalesce(nullif(mennyiseg, ''), $6)
            where id = $1`,
          [sor.fuvar_id, felrako, lerako, jarmu, llm.aru ?? null, llm.mennyiseg ?? null]
        );
        await mentsSoforAdatokat(sor.fuvar_id, adatok);
        // Az új modell megállói a felrakó/lerakó szövegből épülnek újra.
        if (felrako || lerako) {
          // A levelezésből újraépítés csak tény nélküli megállókat érinthet; a régi
          // indexes hivatkozást is leválasztjuk, az újraszinkron sorszám szerint köti vissza.
          await regiMegalloHivatkozasokTorlese(query, sor.fuvar_id);
          await query(`delete from fuvar_megallok g where g.megbizas_id = $1
            and not exists (select 1 from fuvar_megallok x where x.id = g.id and
              (x.gps_erkezes is not null or x.sofor_kesz_at is not null or x.sofor_megerkezett_at is not null or x.varakozas_kezdete is not null))`, [sor.fuvar_id]);
        }
        await frissitsdFuvarozas2Modellt(sor.fuvar_id);
        console.log(`[level-potlas] #${sor.fuvar_id}: ${adatok.megallok.length} megálló a kísérő levélből`);
        db++;
      }
      await query(`update fuvar_megbizasok set level_kiegeszitve_at = now() where id = $1`, [sor.fuvar_id]);
    } catch (err) {
      hibak.push(`#${sor.fuvar_id}: a kísérő levél újraolvasása nem sikerült — ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }
  return db;
}

/** Ennyi régi sort pótolunk egy szinkron-körben — a nyelvi modell hívása nem ingyenes. */
const MAX_SOFOR_POTLAS_KORONKENT = 5;

/**
 * A MÁR BEOLVASOTT, még le nem zárt megbízások sofőr-adatainak pótlása
 * (időablak, rakodóhely cége, helyszíni kontakt, referencia,
 * jármű-előírás). Budaházi Zoltán 2026-09-23-tól nem küldi el e-mailben a
 * megbízást a sofőröknek, ezért a futó fuvaroknál is kellenek ezek az
 * adatok, nem csak az ezután érkezőknél.
 *
 * A napló őrzi minden irat nyers szövegét, így Drive-letöltés nem kell,
 * csak egy nyelvimodell-hívás soronként. A felrako/lerako mezőhöz NEM nyúl:
 * egy futó fuvar megállóinak sorszámához kötődik a sofőr "Megérkeztem" /
 * "Indulok" jelölése — ha menet közben egy új lerakó ékelődne be, a
 * jelölések elcsúsznának. A részleteket a megjelenítés város szerint
 * párosítja a meglévő megállókhoz (sofor-adatok.ts megalloReszlete).
 *
 * Soronként egyszer fut (sofor_adatok_at), akkor is, ha nem talált semmit.
 */
async function soforAdatokPotlasa(hibak: string[]): Promise<number> {
  const sorok = await query<{ id: string; nyers_szoveg: string | null }>(
    `select f.id::text,
            (select n.nyers_szoveg from fuvar_import_naplo n
              where n.fuvar_id = f.id and n.nyers_szoveg is not null
              order by n.frissitve_at desc limit 1) as nyers_szoveg
       from fuvar_megbizasok f
      where f.sofor_adatok_at is null
        and f.forras = 'pdf_import'
        and f.reise_id is null
        and f.statusz not in ('torolt', 'lezarva', 'szamlazva')
        and coalesce(f.lerakas_datum, f.datum) >= current_date - 1
      order by f.datum, f.id
      limit ${MAX_SOFOR_POTLAS_KORONKENT}`
  );
  let potolt = 0;
  for (const sor of sorok) {
    try {
      if (!sor.nyers_szoveg) {
        await query(`update fuvar_megbizasok set sofor_adatok_at = now() where id = $1`, [sor.id]);
        continue;
      }
      const normalizalt = normalizaltSzoveg(sor.nyers_szoveg);
      const partner = felismerPartner(normalizalt);
      const llm = await kivonatolFuvarAdatot(torzsSzoveg(normalizalt, partner?.torzsVege ?? []));
      await mentsSoforAdatokat(sor.id, soforAdatokKivonatbol(llm, sor.nyers_szoveg));
      potolt++;
    } catch (err) {
      hibak.push(`sofőr-adatok pótlása (${sor.id}): ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }
  if (potolt > 0) console.log(`[drive-sync] sofőr-adatok pótolva ${potolt} futó megbízásnál.`);
  return potolt;
}

/**
 * A MÁR BEOLVASOTT sorok megrendelőjének helyesbítése a partner-sablonból.
 *
 * Miért kell: amíg egy megbízó nem szerepel a partnerek.ts listában, a
 * megrendelőt a nyelvi modell tippeli — és rendre a rakodóhely cégét írja
 * be (Ghibli N26/22795 és N26/22824: "Apollo Tyres (Hungary) Kft",
 * 2026-09-17). Amikor a partner utólag bekerül a listába, az ÚJ iratai már
 * jók lesznek, de a korábbi sorok rossz megrendelővel maradnának — és a
 * számla a rossz félnek szólna. A napló őrzi minden irat nyers szövegét,
 * abból az ujjlenyomat most is felismerhető: a sor megrendelője a partner
 * hivatalos neve lesz, a hiányzó fizetési határidő / postázási cím /
 * "nincs hivatkozás" jelölés a partner tartalékából pótlódik.
 *
 * Csak DB-munka (nincs Drive-letöltés, nincs nyelvi modell), és soronként
 * legfeljebb egyszer fut: a napló partner_kod mezője jelzi, melyik sablon
 * szerint helyesbítettük már — a partnerlista változásáig nem nyúl hozzá
 * újra, tehát egy kézi javítást sem ír felül óránként. A már kiszámlázott
 * sorokhoz nem nyúl: ott a kiállított számla a tény, ember döntsön.
 */
async function megrendelokHelyesbitese(hibak: string[], figyelmeztetesek: string[]): Promise<number> {
  const sorok = await query<{
    id: string;
    megrendelo: string | null;
    felrako: string | null;
    lerako: string | null;
    pozicioszam: string | null;
    partner_kod: string | null;
    drive_file_id: string;
    fajlnev: string | null;
    nyers_szoveg: string;
  }>(
    `select f.id::text, f.megrendelo, f.felrako, f.lerako, f.pozicioszam,
            n.partner_kod, n.drive_file_id, n.fajlnev, n.nyers_szoveg
       from fuvar_megbizasok f
       join fuvar_import_naplo n on n.fuvar_id = f.id
      where f.forras = 'pdf_import'
        and f.statusz <> 'torolt'
        and coalesce(f.szamla_szam, '') = ''
        and n.nyers_szoveg is not null
        and n.olvaso is distinct from 'duvenbeck'
      order by f.id`
  );
  let helyesbitett = 0;
  for (const sor of sorok) {
    try {
      const partner = felismerPartner(normalizaltSzoveg(sor.nyers_szoveg));
      if (!partner || partner.kod === sor.partner_kod) continue;
      const regi = sor.megrendelo ?? "";
      const nevValtozik = normalizaltCegKulcs(regi) !== normalizaltCegKulcs(partner.nev);
      // Ha korábban MÁS partnernek néztük, annak tartalék-postacíme és
      // -határideje is rákerülhetett a sorra (a Huncargo 0000065055 a HAPP
      // márkói címét kapta, 2026-09-24) — az ilyen értéket is cseréljük.
      const elozo = partnerKodSzerint(sor.partner_kod);
      await query(
        `update fuvar_megbizasok
            set megrendelo = $2,
                -- A Fuvarozás 2 lap a partner_id-ből írja ki a partnert — a
                -- régi (rossz) partner kulcsát is el kell dobni, lent újra
                -- kitöltjük az új névből.
                partner_id = case when megrendelo is distinct from $2 then null else partner_id end,
                fizetesi_hatarido_nap = case when fizetesi_hatarido_nap is null or fizetesi_hatarido_nap = $6
                                             then $3 else fizetesi_hatarido_nap end,
                postazasi_cim = case when coalesce(trim(postazasi_cim), '') = '' or trim(postazasi_cim) = $7
                                     then $4 else postazasi_cim end,
                pozicioszam_nincs = pozicioszam_nincs or (pozicioszam is null and $5)
          where id = $1`,
        [
          sor.id,
          partner.nev,
          partner.fizetesiHataridoNap ?? null,
          partner.postazasiCim ?? null,
          !!partner.nincsHivatkozas,
          elozo?.fizetesiHataridoNap ?? null,
          elozo?.postazasiCim ?? null,
        ]
      );
      if (await cimekHelyesbitese(sor, partner)) {
        figyelmeztetesek.push(
          `${sor.fajlnev ?? sor.drive_file_id}: a felrakó/lerakó helyén cégnév állt — a címet a partner-sablonból írtuk be.`
        );
      }
      await frissitsdFuvarozas2Modellt(sor.id);
      await query(`update fuvar_import_naplo set partner_kod = $2, frissitve_at = now() where drive_file_id = $1`, [
        sor.drive_file_id,
        partner.kod,
      ]);
      if (nevValtozik) {
        helyesbitett++;
        figyelmeztetesek.push(
          `${sor.fajlnev ?? sor.drive_file_id}: a megrendelő „${regi || "—"}" helyett „${partner.nev}" (a partner-sablon szerint) — nézd át a sort.`
        );
      }
    } catch (err) {
      hibak.push(`megrendelő-helyesbítés (${sor.id}): ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }
  return helyesbitett;
}

/**
 * A MÁR BEOLVASOTT, hivatkozási szám nélküli sorok pótlása a partner
 * determinisztikus olvasójából (pl. Trans-Sped „Fuvarfeladat száma”,
 * trans-sped.ts). Csak DB-munka: a napló őrzi az irat nyers szövegét, nyelvi
 * modell nem fut. Kitöltött számot, „nincs ilyen” jelölést és kiszámlázott
 * sort nem érint, tehát kézi javítást nem ír felül.
 *
 * Csak a saját olvasóval rendelkező partnerek sorait nézi (a napló
 * partner_kod mezője szerint) — a többinél úgysem jönne szám, és az irat
 * teljes szövegét minden szinkronnál fölösleges lenne újra lekérni.
 */
async function hivatkozasokPotlasa(hibak: string[], figyelmeztetesek: string[]): Promise<number> {
  const olvasosPartnerek = PARTNEREK.filter((p) => p.kivon).map((p) => p.kod);
  if (!olvasosPartnerek.length) return 0;
  const sorok = await query<{ id: string; fajlnev: string | null; nyers_szoveg: string }>(
    `select f.id::text, n.fajlnev, n.nyers_szoveg
       from fuvar_megbizasok f
       join lateral (select x.fajlnev, x.nyers_szoveg, x.partner_kod from fuvar_import_naplo x
                      where x.fuvar_id = f.id and x.nyers_szoveg is not null
                      order by x.frissitve_at desc limit 1) n on true
      where f.forras = 'pdf_import'
        and n.partner_kod = any($1::text[])
        and f.statusz <> 'torolt'
        and f.reise_id is null
        and coalesce(trim(f.pozicioszam), '') = ''
        and not coalesce(f.pozicioszam_nincs, false)
        and coalesce(f.szamla_szam, '') = ''
      order by f.id`,
    [olvasosPartnerek]
  );
  let potolt = 0;
  for (const sor of sorok) {
    try {
      const partner = felismerPartner(normalizaltSzoveg(sor.nyers_szoveg));
      const szam = partner?.kivon?.(sor.nyers_szoveg, null).pozicioszam?.trim();
      if (!szam) continue;
      await query(
        `update fuvar_megbizasok set pozicioszam = $2 where id = $1 and coalesce(trim(pozicioszam), '') = ''`,
        [sor.id, szam]
      );
      await frissitsdFuvarozas2Modellt(sor.id);
      potolt++;
      figyelmeztetesek.push(`${sor.fajlnev ?? `#${sor.id}`}: a hiányzó hivatkozási számot (${szam}) az iratból pótoltuk.`);
    } catch (err) {
      hibak.push(`hivatkozás-pótlás (${sor.id}): ${err instanceof Error ? err.message : "ismeretlen hiba"}`);
    }
  }
  return potolt;
}

/**
 * Ha a sor felrakója/lerakója városnév nélküli (a modell a rakodóhely cégét
 * írta a cím helyére — K+N 36998, 2026-10-01: „AWF KFT. UM_15705911”), és
 * a partner-sablon olvasója címet ad, a címet beírjuk. A megállókon csak a
 * címet cseréljük, sorszám szerint — a GPS-tény és a sofőr jelölése marad.
 * Csak városnév nélküli szöveget cserélünk, tehát kézi javítást nem írunk felül.
 */
async function cimekHelyesbitese(
  sor: { id: string; felrako: string | null; lerako: string | null; nyers_szoveg: string },
  partner: NonNullable<ReturnType<typeof felismerPartner>>
): Promise<boolean> {
  if (!partner.kivon) return false;
  const det = partner.kivon(sor.nyers_szoveg, null);
  if (!det.felrako || !det.lerako) return false;
  const ujFelrako = cimPontossaga(sor.felrako) === "ismeretlen" ? det.felrako : null;
  const ujLerako = cimPontossaga(sor.lerako) === "ismeretlen" ? det.lerako : null;
  if (!ujFelrako && !ujLerako) return false;
  await query(`update fuvar_megbizasok set felrako = coalesce($2, felrako), lerako = coalesce($3, lerako) where id = $1`, [
    sor.id,
    ujFelrako,
    ujLerako,
  ]);
  const megallok = await query<{ sorszam: number; tipus: string }>(
    `select sorszam, tipus from fuvar_megallok where megbizas_id = $1 order by sorszam`,
    [sor.id]
  );
  for (const [tipus, uj] of [["felrako", ujFelrako], ["lerako", ujLerako]] as const) {
    if (!uj) continue;
    const cimek = bontsMegallokra(uj);
    const sajat = megallok.filter((m) => m.tipus === tipus);
    if (sajat.length !== cimek.length) continue;
    for (let i = 0; i < sajat.length; i++) {
      await query(`update fuvar_megallok set cim_nyers = $3 where megbizas_id = $1 and sorszam = $2`, [
        sor.id,
        sajat[i].sorszam,
        cimek[i],
      ]);
    }
  }
  console.log(`[drive-sync] #${sor.id}: cím a partner-sablonból — fel: ${ujFelrako ?? "marad"}, le: ${ujLerako ?? "marad"}`);
  return true;
}

/**
 * A teljes Drive-import lefutása: új fájlok felvitele + korábbi hiányos
 * sorok pótlása. Ugyanazt a két lépést végzi, mint eddig a Claude-routine +
 * a /api/fuvarozas/drive-import + drive-hianyok/drive-frissites páros —
 * csak most egy folyamaton belül, közvetlen adatbázis-hívásokkal (nincs
 * belső HTTP loopback), és Claude helyett egy olcsó OpenRouter-modellel.
 */
export async function vegrehajtDriveSync(): Promise<DriveSyncEredmeny> {
  // Az óránkénti cron és a „Frissítés” gomb ne fusson egyszerre: mindkettő
  // ugyanazokat a fájlokat látta volna újnak (dupla letöltés, dupla
  // OpenRouter-költség — audit RACE-5).
  const zar = await egyetlenPeldanyban(ZAR_KULCS.driveSync, vegrehajtDriveSyncBelso);
  if (!zar.futott) throw new Error("A Drive-szinkron épp fut — próbáld újra pár perc múlva.");
  return zar.eredmeny;
}

async function vegrehajtDriveSyncBelso(): Promise<DriveSyncEredmeny> {
  const hibak: string[] = [];
  const drive = driveClient();
  const [uj, potoltSorok] = await Promise.all([
    ujFajlokFeldolgozasa(drive, hibak),
    hianyokPotlasa(drive, hibak),
  ]);
  // Az új iratok után, hogy a most felvett sorok naplója már megvan.
  const figyelmeztetesek = [...uj.figyelmeztetesek];
  const helyesbitettMegrendelok = await megrendelokHelyesbitese(hibak, figyelmeztetesek);
  await hivatkozasokPotlasa(hibak, figyelmeztetesek);
  await levelSzovegPotlasa(hibak);
  await soforAdatokPotlasa(hibak);
  return {
    ujFuvarok: uj.ujFuvarok,
    vizsgaltFajlok: uj.vizsgaltFajlok,
    osszefuzottDokumentumok: uj.osszefuzottDokumentumok,
    levaltottRegiSorok: uj.levaltottRegiSorok,
    elutasitottIratok: uj.elutasitottIratok,
    helyesbitettMegrendelok,
    figyelmeztetesek,
    potoltSorok,
    hibak,
  };
}

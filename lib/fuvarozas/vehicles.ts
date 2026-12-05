// Saját járművek — sofőr <-> rendszám(ok) <-> szín. NEM "use server" fájl,
// bárhonnan importálható (kliens- és szerveroldalon is).
//
// Ez az egységes forrás arra, hogy a jármű megjelenítése ("Gergő —
// AOPU-427/AOTY-474") és a hozzá tartozó szín mindenhol egységes legyen
// az appban (Megbízások kocsiválasztó és lista, GPS-pozíció kártyák, stb.).
//
// 2026-10-10 (törzsadat, 2. fázis): a járművek forrása a fuvar_jarmuvek tábla
// — a szerver a lib/fuvarozas/jarmuvek-db.ts getJarmuvek() függvényével
// olvassa (gyorsítótárral), és az eredményt ide, a `jarmuLista()` mögé
// regisztrálja. Az alábbi SAJAT_JARMUVEK a TARTALÉK (DB-hiba, a migráció
// előtt, tesztek, kliensoldali alapérték). A kereső segédek egy opcionális
// `lista` paramétert kapnak; ha elmarad, a legutóbb betöltött listával
// (vagy a tartalékkal) dolgoznak. A flotta 4 kamionos lesz — egyetlen
// darabszám vagy rendszám se legyen ezen kívül beégetve.

export type JarmuSzin = "blue" | "yellow" | "green" | "purple";

/** A választható jármű-színek, felületi sorrendben. */
export const JARMU_SZINEK: JarmuSzin[] = ["blue", "yellow", "green", "purple"];

export function jarmuSzinE(v: unknown): v is JarmuSzin {
  return typeof v === "string" && (JARMU_SZINEK as string[]).includes(v);
}

export type SajatJarmu = {
  /** fuvar_jarmuvek.kod ('AOPU-427', 'NMZ-492', 'JANI', …) — a DB-vel való összekötés kulcsa. */
  kod?: string;
  /** fuvar_jarmuvek.id — csak a DB-ből töltött listán. */
  id?: string;
  /** A hozzárendelt sofőr alkalmazott-azonosítója (fuvar_jarmuvek.sofor_id) — csak a DB-ből töltött listán. */
  soforAlkalmazottId?: string | null;
  sofor: string;
  /** Megjelenítendő azonosító — rendszám(ok) vagy egy még gyártás alatt álló jármű neve. */
  label: string;
  /** GPS/rendszám-egyeztetéshez használt rendszámok — üres tömb, ha még nincs rendszáma a járműnek. */
  rendszamok: string[];
  /**
   * Rendszám-írásváltozatok, amiket egy-egy MEGBÍZÓ következetesen rosszul
   * ír a saját törzsadatában. Csak felismerésre szolgálnak — a jármű
   * megjelenített `label`-je mindig a VALÓDI rendszám marad, nehogy a partner
   * hibája bekerüljön a mi papírjainkba.
   */
  irasvaltozatok?: string[];
  szin: JarmuSzin;
  /** Ecofleet Vehicles/get szerinti objectId (getTrips/idővonal hívásokhoz) — null, ha a jármű nincs Ecofleet-be kötve. */
  ecofleetObjectId: string | null;
  /**
   * A sofőr TELJES neve(i) a Dolgozók törzsadatban (alkalmazottak.name) —
   * a dolgozói mobil nézet ezzel köti a bejelentkezett alkalmazottat a
   * kocsihoz (lib/fuvarozas/sofor.ts findJarmuByEmployeeName). Több alak is
   * megadható, ha a becenév és a hivatalos név eltér ("Takács Micó" /
   * "Takács Miklós"). Ha egyik sem egyezik, tartalék a keresztnév szó
   * szerinti egyezése a `sofor` mezővel.
   */
  alkalmazottNevek?: string[];
};

export const SAJAT_JARMUVEK: SajatJarmu[] = [
  { kod: "AOPU-427", sofor: "Gergő", label: "AOPU-427/AOTY-474", rendszamok: ["AOPU-427", "AOTY-474"], szin: "blue", ecofleetObjectId: "1144376", alkalmazottNevek: ["Vadon Gergő"] },
  // A Duvenbeck törzsadatában Micó rendszáma felcserélt betűkkel szerepel
  // ("NZM492" az "NMZ-492" helyett), minden megbízásukon és rakománylistájukon
  // egyformán. A hibát jeleztük nekik; amíg nem javítják, enélkül minden
  // Duvenbeck-fuvaruk "ismeretlen kocsi" maradna. Ha javítják, ez a sor
  // ártalmatlanul itt maradhat.
  { kod: "NMZ-492", sofor: "Micó", label: "NMZ-492/XZV-926", rendszamok: ["NMZ-492", "XZV-926"], irasvaltozatok: ["NZM-492"], szin: "yellow", ecofleetObjectId: "369485", alkalmazottNevek: ["Takács Micó", "Takács Miklós"] },
  { kod: "JANI", sofor: "Jani", label: "DAF XG (Gyártás alatt)", rendszamok: [], szin: "green", ecofleetObjectId: null },
];

/** Szín -> tömör pötty osztály (pl. legördülő listákban, ahol nincs hely egy teljes Badge-nek). */
export const JARMU_SZIN_DOT_CLASS: Record<JarmuSzin, string> = {
  blue: "bg-blue-500",
  yellow: "bg-yellow-500",
  green: "bg-green-500",
  purple: "bg-purple-500",
};

// ---------------------------------------------------------------------------
// Az aktuális járműlista (a szerveren a DB-ből betöltött, különben a tartalék).
// globalThis-en tárolva, hogy a Next különböző szerver-rétegei (RSC, route
// handler, ütemező) ugyanazt lássák; a böngészőben sosem állítódik be.

const LISTA_KULCS = "__wwpJarmuLista";

/** A legutóbb betöltött saját járművek (a DB-ből), vagy a tartalék SAJAT_JARMUVEK. */
export function jarmuLista(): SajatJarmu[] {
  const l = (globalThis as Record<string, unknown>)[LISTA_KULCS];
  return Array.isArray(l) && l.length > 0 ? (l as SajatJarmu[]) : SAJAT_JARMUVEK;
}

/** CSAK a szerveroldali betöltő (jarmuvek-db.ts) hívja. */
export function jarmuListaBeallitasa(lista: SajatJarmu[]): void {
  (globalThis as Record<string, unknown>)[LISTA_KULCS] = lista;
}

/** Kód szerinti keresés ('AOPU-427', 'JANI'). */
export function findJarmuByKod(kod: string | null | undefined, lista: SajatJarmu[] = jarmuLista()): SajatJarmu | null {
  if (!kod) return null;
  return lista.find((j) => j.kod === kod) ?? null;
}

/** Egy fuvar_jarmuvek sor (a sofőr nevével) — a DB-ből töltött lista nyers alakja. */
export type JarmuTorzsSor = {
  id: string;
  kod: string;
  cimke: string;
  vontato_rendszam: string | null;
  potkocsi_rendszam: string | null;
  irasvaltozatok: string[] | null;
  szin: string | null;
  ecofleet_object_id: string | null;
  sofor_id: string | null;
  sofor_nev: string | null;
  sofor_becenev: string | null;
};

/**
 * DB-sorokból SajatJarmu lista. A sofőr rövid neve: sofor_becenev, különben a
 * tartalék lista azonos kódú elemének neve, különben a hivatalos név utolsó
 * szava ("Vadon Gergő" → "Gergő"), végső esetben a kód. A dolgozói
 * bejelentkezés összerendeléséhez (alkalmazottNevek) a DB szerinti
 * hozzárendelt sofőr neve kerül be — a tartalék lista nevei nem, hogy egy
 * a felületen levett sofőr ne maradjon jogosult a kocsi irataira. Kivétel a
 * 031-es migráció előtti sor (se sofőr, se becenév): ott a mai, beépített
 * összerendelés marad érvényben, hogy az átállás alatt se vesszen el a jog.
 */
export function jarmuvekSorokbol(sorok: JarmuTorzsSor[], tartalek: SajatJarmu[] = SAJAT_JARMUVEK): SajatJarmu[] {
  return sorok.map((s) => {
    const regi = tartalek.find((t) => t.kod === s.kod);
    const nev = s.sofor_nev?.trim() || null;
    const sofor = s.sofor_becenev?.trim() || regi?.sofor || (nev ? nev.split(/\s+/).pop()! : s.kod);
    return {
      kod: s.kod,
      id: String(s.id),
      soforAlkalmazottId: s.sofor_id != null ? String(s.sofor_id) : null,
      sofor,
      label: s.cimke?.trim() || regi?.label || s.kod,
      rendszamok: [s.vontato_rendszam, s.potkocsi_rendszam].map((r) => r?.trim() ?? "").filter((r) => r.length > 0),
      irasvaltozatok: (s.irasvaltozatok ?? []).filter((r) => r.trim().length > 0),
      szin: jarmuSzinE(s.szin) ? s.szin : regi?.szin ?? "blue",
      ecofleetObjectId: s.ecofleet_object_id?.trim() || null,
      alkalmazottNevek: nev ? [nev] : s.sofor_id == null && s.sofor_becenev == null ? [...(regi?.alkalmazottNevek ?? [])] : [],
    };
  });
}

export function jarmuLabel(j: SajatJarmu): string {
  return `${j.sofor} — ${j.label}`;
}

function normalizePlate(p: string): string {
  return p.replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

/**
 * Ecofleet-kötés rendszám alapján (2026-12-05): azoknak a törzs-soroknak,
 * amelyeknek még nincs Ecofleet-azonosítójuk, megkeresi az Ecofleet
 * getLastData objektumai közül azt, amelyiknek a rendszáma a vontatóé.
 * Csak egyértelmű egyezést ad: ha több objektum ugyanazzal a rendszámmal jön,
 * vagy az objektum már egy másik kocsié, nem köt — kézzel kell rendbe tenni.
 */
export function ecofleetKotesRendszamAlapjan(
  sorok: Pick<JarmuTorzsSor, "id" | "vontato_rendszam" | "ecofleet_object_id">[],
  gps: { objectId: unknown; plate?: unknown }[]
): { id: string; objectId: string }[] {
  const foglalt = new Set(sorok.map((s) => s.ecofleet_object_id?.trim()).filter((x): x is string => !!x));
  const ki: { id: string; objectId: string }[] = [];
  for (const s of sorok) {
    if (s.ecofleet_object_id?.trim()) continue;
    const norm = normalizePlate(s.vontato_rendszam ?? "");
    if (!norm) continue;
    const talalat = [
      ...new Set(
        gps
          .filter((g) => typeof g.plate === "string" && normalizePlate(g.plate) === norm)
          .map((g) => String(g.objectId ?? "").trim())
          .filter((x) => /^\d+$/.test(x))
      ),
    ];
    if (talalat.length !== 1 || foglalt.has(talalat[0])) continue;
    foglalt.add(talalat[0]);
    ki.push({ id: String(s.id), objectId: talalat[0] });
  }
  return ki;
}

/**
 * Rendszám (bármilyen írásmóddal: kötőjellel, anélkül) alapján visszaadja a
 * hozzá tartozó saját járművet, ha van. A valódi rendszámok után a partnerek
 * ismert elírásait (`irasvaltozatok`) is megnézi — lásd ott.
 */
export function findJarmuByPlate(plate: string, lista: SajatJarmu[] = jarmuLista()): SajatJarmu | null {
  const norm = normalizePlate(plate);
  if (!norm) return null;
  return (
    lista.find((j) => j.rendszamok.some((r) => normalizePlate(r) === norm)) ??
    lista.find((j) => (j.irasvaltozatok ?? []).some((r) => normalizePlate(r) === norm)) ??
    // A jármű törzs-kódja (fuvar_jarmuvek.kod) is azonosít — a fuvarozas2
    // jarmu_kod / elokeszites_jarmu mezője ezt hordozza; a rendszám nélküli
    // jármű ("JANI") csak így ismerhető fel.
    lista.find((j) => j.kod != null && normalizePlate(j.kod) === norm) ??
    null
  );
}

/**
 * Rendszám-szerű darabok egy szabad szövegben ("AOPU-427 AOTY-474",
 * "NMZ492/XZV926", "AOPU427,/AOTY474"). Ugyanaz a szűk alak, mint a
 * Duvenbeck-olvasóban: 3–4 betű + 3 számjegy, kötőjellel vagy anélkül — a
 * hosszabb azonosítók (HU13500287, UH748629) nem illeszkednek.
 */
const RENDSZAM_ALAK = /\b([A-Z]{3,4})-?(\d{3})\b/g;

/**
 * Ugyanaz szóhatár nélkül — CSAK a szóközöktől megtisztított szövegre, ahol a
 * két rendszám egymáshoz tapad ("AOPU-427AOTY-474"). Itt a találatnak pontosan
 * egyeznie kell egy saját rendszámmal (elgépelés-tűrés nélkül), ezért a lazább
 * alak nem tippel.
 */
const RENDSZAM_ALAK_TAPADO = /([A-Z]{3,4})-?(\d{3})/g;

/** Két normalizált rendszám Levenshtein-távolsága — az elgépelt rendszámok felismeréséhez. */
function szerkesztesiTavolsag(a: string, b: string): number {
  const sor = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let elozo = sor[0];
    sor[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = sor[j];
      sor[j] = Math.min(sor[j] + 1, sor[j - 1] + 1, elozo + (a[i - 1] === b[j - 1] ? 0 : 1));
      elozo = temp;
    }
  }
  return sor[b.length];
}

/** Legfeljebb ennyi karakternyi eltérést tekintünk elgépelésnek egy rendszámban ("AODU427" → AOPU-427). */
const RENDSZAM_ELTERES_HATAR = 1;

/**
 * Egy megbízásból kiolvasott szabad szöveghez ("Rendszám: AOPU-427 AOTY-474",
 * "NMZ492/XZV926", "Vadon Gergő") megkeresi a saját járművet.
 *
 * A megbízók szinte mindig a VONTATÓ ÉS A PÓTKOCSI rendszámát EGYÜTT írják
 * a megbízásra, ezért a szöveg egésze soha nem egyezett egyetlen rendszámmal
 * sem (findJarmuByPlate), és a Drive-importból a Kocsi mező üresen jött —
 * minden ilyen fuvarnál kézzel kellett kocsit választani (Hajdúspedíció
 * "NMZ492/XZV926", BB-Logistic "AOPU-427 AOTY-474", Ghibli "AOPU427/AOTY474",
 * 2026-09-17/18). Itt a szöveg MINDEN rendszám-szerű darabját külön nézzük:
 *
 *   1. pontos egyezés (a valódi rendszámok és az ismert írásváltozatok);
 *   2. ha nincs pontos, egyetlen karakternyi elgépelés (RBT: "AODU427");
 *   3. ha rendszám nincs a szövegben, a sofőr neve (resolveJarmu).
 *
 * Ha a darabok KÜLÖNBÖZŐ járművekre mutatnak (két kocsi egy megbízáson,
 * vagy egy elgépelés véletlenül máshoz áll közel), nem tippelünk: null —
 * a Kocsi mezőt ilyenkor ember tölti ki, ahogy eddig.
 */
export function findJarmuInSzoveg(szoveg: string | null | undefined, lista: SajatJarmu[] = jarmuLista()): SajatJarmu | null {
  if (!szoveg) return null;
  const jeloltek = [...new Set([...szoveg.toUpperCase().matchAll(RENDSZAM_ALAK)].map((m) => m[1] + m[2]))];
  if (jeloltek.length === 0) {
    // Szétszórt betűs rendszám: némelyik PDF-ből karakterenként, szóközökkel
    // jön a szám ("N M Z - 4 9 2 , X Z V - 9 2 6" — EUCARGO, #281), így a
    // fenti alak semmit sem talált, és a fuvar "kocsi nélkül" maradt. A
    // szóközök összehúzása után CSAK pontos rendszám-egyezést fogadunk el
    // (elgépelés-tűrés nélkül), hogy az összeragasztott szöveg ne tippeljen.
    const tomor = szoveg.toUpperCase().replace(/\s+/g, "");
    const pontosak = new Set(
      [...tomor.matchAll(RENDSZAM_ALAK_TAPADO)].map((m) => findJarmuByPlate(m[1] + m[2], lista)).filter((j): j is SajatJarmu => j !== null)
    );
    if (pontosak.size === 1) return [...pontosak][0];
    return findJarmuBySoforNev(szoveg, lista);
  }

  const talalatok = new Set<SajatJarmu>();
  for (const jelolt of jeloltek) {
    const pontos = findJarmuByPlate(jelolt, lista);
    if (pontos) {
      talalatok.add(pontos);
      continue;
    }
    const kozeliek = lista.filter((j) =>
      j.rendszamok.some((r) => szerkesztesiTavolsag(jelolt, normalizePlate(r)) <= RENDSZAM_ELTERES_HATAR)
    );
    if (kozeliek.length === 1) talalatok.add(kozeliek[0]);
  }
  if (talalatok.size === 1) return [...talalatok][0];
  // Egy idegen rendszám mellett a sofőr neve még dönthet; két saját jármű
  // egy szövegben viszont kétértelmű — azt nem döntjük el gép által.
  return talalatok.size === 0 ? findJarmuBySoforNev(szoveg, lista) : null;
}

/** Ékezet- és írásjel-független összehasonlító alak ("Vadon Gergő" → "vadon gergo"). */
function normalizeNev(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Sofőrnév szabad szövegben: a "Sofőr — címke" alak és a keresztnév
 * (resolveJarmu) mellett a teljes nevet ("Vadon Gergő", "Takács Miklós") és
 * a keresztnevet bárhol a szövegben ("sofőr: Gergő") is elfogadja — szóhatáron,
 * hogy egy másik név része ne egyezzen. Csak egyértelmű találatot ad vissza.
 */
function findJarmuBySoforNev(szoveg: string, lista: SajatJarmu[]): SajatJarmu | null {
  const gyors = resolveJarmu(szoveg, lista);
  if (gyors) return gyors;
  const norm = normalizeNev(szoveg);
  if (!norm) return null;
  const szavak = new Set(norm.split(" "));
  const talalatok = lista.filter(
    (j) =>
      (j.alkalmazottNevek ?? []).some((n) => norm.includes(normalizeNev(n))) ||
      szavak.has(normalizeNev(j.sofor))
  );
  return talalatok.length === 1 ? talalatok[0] : null;
}

/** Egy elmentett "Sofőr — címke" szöveg alapján visszaadja a hozzá tartozó saját járművet, ha van. */
function jarmuCimkeSzerint(value: string, lista: SajatJarmu[]): SajatJarmu | null {
  // Kis-/nagybetű-független: a DB-címke ("DAF XG (gyártás alatt)") és a régi,
  // elmentett szöveg ("DAF XG (Gyártás alatt)") csak ebben térhet el.
  const v = value.trim().toLowerCase();
  return lista.find((j) => jarmuLabel(j).toLowerCase() === v) ?? null;
}

/**
 * Egy jármű-mezőben elmentett bármilyen szöveghez (a mai "Sofőr — címke"
 * formátumtól a régebbi, csak sofőrnevet vagy csak rendszámot tartalmazó
 * bejegyzésekig) megkeresi a hozzá tartozó saját járművet, hogy a színes
 * jelölés mindenhol megjelenjen, függetlenül attól, mikor/hogyan lett a
 * mező kitöltve. Sorrend: pontos "Sofőr — címke" egyezés, majd rendszám,
 * majd sofőrnév (a szöveg eleje vagy egésze).
 */
export function resolveJarmu(value: string, lista: SajatJarmu[] = jarmuLista()): SajatJarmu | null {
  const exact = jarmuCimkeSzerint(value, lista);
  if (exact) return exact;

  const byPlate = findJarmuByPlate(value, lista);
  if (byPlate) return byPlate;

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  return (
    lista.find(
      (j) =>
        j.sofor.toLowerCase() === trimmed ||
        trimmed.startsWith(j.sofor.toLowerCase() + " ") ||
        trimmed.startsWith(j.sofor.toLowerCase() + "—") ||
        trimmed.startsWith(j.sofor.toLowerCase() + "-")
    ) ?? null
  );
}


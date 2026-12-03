// A Ma oldal kocsi-oszlopának „tükör” sorai (Budaházi Zoltán, 2026-09-28,
// 18-as terv): középen a lépcső, balra a TERV (hely, ablak), jobbra a TÉNY
// (GPS / sofőr). A GPS nem tervezett állása nem a lap tetején, hanem itt,
// időrendben a helyén:
//   • ha egy olyan megálló városában volt, amelyre a GPS nem jelzett
//     érkezést (a cím nincs pontosan meg — Polgár, Pap tanya; Budapest,
//     Sörgyár u.), akkor annál a megállónál, „Ez a hely” rögzítéssel;
//   • különben külön sorként az első olyan megálló elé, ahová a kocsi még
//     nem érkezett meg, vagy csak utána érkezett.
//
// Tiszta függvény (nincs adatbázis) — scripts/teszt-ma-tukor.ts teszteli.

import { varosNev } from "@/lib/fuvarozas/varos";
import { kontaktNev, kontaktTelefon, megalloReszlete, type MegalloReszlet } from "@/lib/fuvarozas/sofor-adatok";
import { napiSorrend, tervIdoMegbizasbol } from "@/lib/fuvarozas2/napi-sorrend";
import { alkalmazMenetSorrendet } from "@/lib/menet/menet-alap";
import { ervenyesAblak } from "@/lib/fuvarozas2/ablak-alap";

const NAP_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });
const budapestNap = (d: Date) => NAP_FMT.format(d);

export type TukorAllas = {
  percek: number;
  cim: string | null;
  tol: string;
  ig: string;
  folyamatban: boolean;
  /** Ha a GPS-állás koordinátája megvan: „Ez a hely” — a megálló címéhez rögzíthető. */
  rogzites: { megbizasId: string; sorszam: number; lat: number; lon: number } | null;
};

export type TukorSor =
  | { tipus: "fuvar"; fuvarId: string; partner: string; hivatkozas: string | null; jelleg: "ber" | "sajat" }
  | {
      tipus: "megallo";
      fuvarId: string;
      felLe: "felrako" | "lerako";
      varos: string;
      /** Terv: időablak, más napra a nap nevével („kedd 08:00–12:00”). */
      terv: string | null;
      /** Tény: „07:16–09:24”, „ott 14:40 óta”, „ETA 17:35”. */
      teny: string | null;
      /** Eltérés a tervtől: „+18 p”, „késik 35 p”, „ablakban”, „+35 p várható”. */
      elteres: string | null;
      allapot: "kesz" | "most" | "kovetkezo" | "hatra";
      kiemelt: "kesik" | "varakozik" | null;
      allas: TukorAllas | null;
      ceg: string | null;
      kontaktNev: string | null;
      telefon: string | null;
    }
  | { tipus: "allas"; allas: TukorAllas };

export type TukorMegallo = {
  sorszam: number;
  tipus: "felrako" | "lerako";
  cim_nyers: string;
  ablak_tol: string | null;
  ablak_ig: string | null;
  gps_erkezes: string | null;
  gps_tavozas: string | null;
  /** A sofőr „Megérkeztem” koppintása — ha a GPS még nem látta, ez az érkezés. */
  sofor_megerkezett_at?: string | null;
  sofor_kesz_at: string | null;
  varakozas_kezdete: string | null;
  varakozas_vege: string | null;
  tervezett_nap: string | null;
};

export type TukorFuvar = {
  id: string;
  partner: string | null;
  hivatkozas: string | null;
  jelleg: "ber" | "sajat";
  megallo_reszletek: MegalloReszlet[] | null;
  megallok: TukorMegallo[];
  /**
   * A fuvar már lezárult (teljesítve vagy későbbi állapot): minden megállója
   * kész, akkor is, ha a GPS-távozás / sofőr-kész jelölés hiányzik — nem
   * késhet, nem lehet „most” vagy „következő”. (Gergő #293, 2026-10-06:
   * délben lerakva, este számlázva — addig eltűnt a tükörből, és a debreceni
   * GPS-állás „nem tervezett” lett.)
   */
  lezart?: boolean;
  /** A felrakás / lerakás napja (YYYY-MM-DD) — a közös sorrendhez; ha hiányzik, a megállók tervezett napjából. */
  felrakasNap?: string | null;
  lerakasNap?: string | null;
  /**
   * Korábbi napról csúszó, még nyitott fuvar (a lerakás napja elmúlt): a
   * még el nem ért megállóinál „csúszik” jelölés, ha más eltérés nincs.
   */
  csuszik?: boolean;
  /** A megbízás felrakási ablakának kezdete és az időpont-mező (pl. „06:00”) — a terv-időhöz, mint a többi nézetben. */
  felrakasAblakTol?: string | null;
  idopont?: string | null;
};

export type TukorGpsAllas = { kezdet: Date; veg: Date; cim: string | null; percek: number; lat: number | null; lon: number | null };

/** A Postgres „2026-09-20 07:00:00+00" alakját is érti. */
function idobelyeg(d: Date | string | null | undefined): Date | null {
  if (!d) return null;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : d;
  let s = d.trim().replace(" ", "T");
  if (/[+-]\d{2}$/.test(s)) s += ":00";
  const t = new Date(s);
  return Number.isNaN(t.getTime()) ? null : t;
}
const ORA = (d: Date | null) =>
  d ? d.toLocaleTimeString("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" }) : "—";
const perc = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 60000);
const napNeve = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("hu-HU", { timeZone: "UTC", weekday: "long" });
const ekezetNelkul = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * A kocsi fuvarjai a közös sorrendben (napi-sorrend.ts): nap, utána a már
 * elkezdettek vagy lezártak a legkorábbi tényük szerint (a tény nélkül
 * lezárt a tervezett helyén, de nem a következő mögött), majd a kiírt
 * ablakkal bírók az ablak szerint, végül az időpont nélküliek láncolva /
 * id szerint. A dátum+sorszám nem elég: Gergő 09-29-i napján a később
 * rögzített, de már elkezdett RBT-fuvar (#284) a korábban rögzített, utána
 * következő saját fuvar (#275) mögé került. Ablak nélkül nincs
 * helykitöltő idő (a régi `tervezett_nap 00:00+00` budapesti 02:00 volt).
 * Ha a napra JÓVÁHAGYOTT menet van (lib/menet), annak sorrendje dönt.
 */
function fuvarSorrend(fuvarok: TukorFuvar[], menetSorrend: readonly string[] | null, kezdoCim: string | null): TukorFuvar[] {
  return alkalmazMenetSorrendet(napiSorrend(fuvarok, (f) => {
    const felrakok = f.megallok.filter((g) => g.tipus === "felrako");
    const lerakok = f.megallok.filter((g) => g.tipus === "lerako");
    const felrakasNap = f.felrakasNap ?? felrakok[0]?.tervezett_nap ?? f.megallok[0]?.tervezett_nap ?? null;
    const lerakasNap = f.lerakasNap ?? lerakok.at(-1)?.tervezett_nap ?? f.megallok.at(-1)?.tervezett_nap ?? felrakasNap;
    const tenyek = f.megallok
      .flatMap((g) => [idobelyeg(g.gps_erkezes), idobelyeg(g.sofor_megerkezett_at ?? null), idobelyeg(g.sofor_kesz_at)])
      .filter((d): d is Date => d !== null)
      .map((d) => d.getTime());
    // Terv: mint minden más nézetben, a megbízás felrakási ablaka, különben
    // az időpont-mező (tervIdoMegbizasbol) — az időpont-mező a megállókra nem
    // kerül át, és a lerakó ablaka nem felrakási időpont. Ha a megbízáson
    // egyik sincs, az első felrakó megálló ablaka.
    const tervIdo =
      tervIdoMegbizasbol(felrakasNap, f.felrakasAblakTol ?? null, f.idopont ?? null) ??
      idobelyeg(felrakok[0]?.ablak_tol ?? null)?.getTime() ??
      null;
    return {
      id: f.id,
      felrakasNap,
      lerakasNap,
      felrako: felrakok[0]?.cim_nyers ?? null,
      lerako: lerakok.at(-1)?.cim_nyers ?? null,
      tenyIdo: tenyek.length ? Math.min(...tenyek) : null,
      lezart: !!f.lezart,
      tervIdo,
    };
  }, kezdoCim), menetSorrend, (f) => f.id);
}

export function tukorSorok(be: {
  fuvarok: TukorFuvar[];
  allasok: TukorGpsAllas[];
  /** Élő GPS-becslés a következő megállóhoz (ha nem bizonytalan). */
  eta: Date | null;
  /** Az ETA célja (város) — csak az ezzel egyező megállónál jelenik meg. Null: a következőnél. */
  etaCel?: string | null;
  most: Date;
  /** A mai nap (YYYY-MM-DD, Budapest). */
  ma: string;
  /** A mai JÓVÁHAGYOTT menet megbízás-sorrendje (lib/menet), ha van — különben a közös napi szabály. */
  menetSorrend?: readonly string[] | null;
  /** A kocsi előző lerakója: innen indul az időpont nélküli fuvarok lánca (napi-sorrend.ts). */
  kezdoCim?: string | null;
}): TukorSor[] {
  const { most, ma } = be;
  const allasok = be.allasok.map((a) => ({ ...a, felhasznalva: false }));
  const allasSor = (a: (typeof allasok)[number], megallo: { megbizasId: string; sorszam: number } | null): TukorAllas => ({
    percek: a.percek,
    cim: a.cim,
    tol: ORA(a.kezdet),
    ig: ORA(a.veg),
    folyamatban: perc(most, a.veg) <= 5,
    rogzites: megallo && a.lat != null && a.lon != null ? { ...megallo, lat: a.lat, lon: a.lon } : null,
  });

  const eredmeny: TukorSor[] = [];
  // A megálló tényleges ideje — ehhez sorolódnak be a különálló állások.
  const rendezoIdo = new Map<TukorSor, number | null>();
  const fuvarok = fuvarSorrend(be.fuvarok, be.menetSorrend ?? null, be.kezdoCim ?? null);
  // Ahol a kocsi MOST áll (GPS-érkezés, nincs kész) — akkor is „most”, ha egy
  // előtte álló megálló még nyitott (Micó 09-29: a két etei lerakó közül a
  // másodikon kezdett, az első „következő” lett, a valódi „most” szürke).
  const mostItt = fuvarok.filter((f) => !f.lezart).flatMap((f) => f.megallok).find((g) => g.gps_erkezes && !g.gps_tavozas && !g.sofor_kesz_at) ?? null;
  let kovetkezoVolt = false;
  const etaCel = be.etaCel ? ekezetNelkul(varosNev(be.etaCel) ?? be.etaCel) : null;
  for (const f of fuvarok) {
    eredmeny.push({ tipus: "fuvar", fuvarId: f.id, partner: f.partner ?? "(nincs megbízó)", hivatkozas: f.hivatkozas, jelleg: f.jelleg });
    for (const g of f.megallok) {
      const kesz = !!(f.lezart || g.gps_tavozas || g.sofor_kesz_at);
      const erk = idobelyeg(g.gps_erkezes ?? g.sofor_megerkezett_at ?? null);
      const tav = idobelyeg(g.gps_tavozas ?? g.sofor_kesz_at);
      // „Csak dátum” ablak (00:00–00:00): nincs időpont, késés sem számolható belőle.
      const ab = ervenyesAblak(g.ablak_tol ?? null, g.ablak_ig ?? null);
      const tol = idobelyeg(ab.tol);
      const ig = idobelyeg(ab.ig);
      const varos = varosNev(g.cim_nyers) ?? g.cim_nyers;
      const varakozik = !f.lezart && !!(g.varakozas_kezdete && !g.varakozas_vege);

      // A GPS nem jelzett érkezést, de a kocsi a megálló városában állt: az
      // állás ide tartozik — a megálló címe nincs pontosan meg.
      let allas: TukorAllas | null = null;
      // A megálló GPS-érintése maga is egy állás: az időben vele átfedő állás
      // ne jelenjen meg külön „nem tervezett”-ként (#300 Olaszliszka,
      // 2026-10-07: a városszintű egyezés Erdőbényén volt, a sor duplán látszott).
      if (erk) {
        const veg = tav ?? most;
        for (const x of allasok) if (!x.felhasznalva && x.kezdet <= veg && x.veg >= erk) x.felhasznalva = true;
      }
      if (!erk) {
        const v = ekezetNelkul(varos);
        const a = v.length >= 3 ? allasok.find((x) => !x.felhasznalva && ekezetNelkul(x.cim ?? "").includes(v)) : undefined;
        if (a) {
          a.felhasznalva = true;
          allas = allasSor(a, { megbizasId: f.id, sorszam: g.sorszam });
        }
      }

      let allapot: "kesz" | "most" | "kovetkezo" | "hatra" = "kesz";
      if (!kesz) {
        if (g === mostItt || (!mostItt && !kovetkezoVolt && allas?.folyamatban)) allapot = "most";
        else if (!kovetkezoVolt) {
          allapot = "kovetkezo";
          kovetkezoVolt = true;
        } else allapot = "hatra";
        if (allapot === "most" && !mostItt) kovetkezoVolt = true;
      }
      // Csak a mai, élő érkezés ETA: ha a lánc egy későbbi napra tolta (a megálló terve
      // egy másik nap), az nem érkezés-becslés, hanem a terv napja (#373, 2026-11-13: „ETA 08:00”).
      const etaIde = allapot === "kovetkezo" && be.eta && budapestNap(be.eta) === ma && (!etaCel || etaCel === ekezetNelkul(varos)) ? be.eta : null;

      const masNap = g.tervezett_nap && g.tervezett_nap !== ma ? napNeve(g.tervezett_nap) : null;
      const ablak = tol || ig ? (tol && ig && ORA(tol) !== ORA(ig) ? `${ORA(tol)}–${ORA(ig)}` : ORA(tol ?? ig)) : null;
      const terv = [masNap, ablak].filter(Boolean).join(" ") || null;

      let teny: string | null = null;
      // A lezárt fuvar megállójánál időpont nélkül is kész (nincs „—”).
      if (kesz) teny = erk && tav ? `${ORA(erk)}–${ORA(tav)}` : tav || erk ? ORA(tav ?? erk) : allas ? `állt ${allas.tol}–${allas.ig}` : null;
      else if (erk) teny = varakozik ? `várakozik ${perc(most, idobelyeg(g.varakozas_kezdete)!)} p` : `ott ${ORA(erk)} óta`;
      else if (allas) teny = allas.folyamatban ? `áll ${allas.tol} óta` : `állt ${allas.tol}–${allas.ig}`;
      else if (etaIde) teny = `várható ${ORA(etaIde)}`;

      let elteres: string | null = null;
      const tenyKezdet = erk ?? (kesz ? tav : null);
      if (tenyKezdet && ig && tenyKezdet > ig) elteres = `+${perc(tenyKezdet, ig)} p`;
      else if (tenyKezdet && tol && ig) elteres = "ablakban";
      else if (!kesz && ig && ig < most) elteres = `késik ${perc(most, ig)} p`;
      else if (etaIde && ig && etaIde > ig) elteres = `+${perc(etaIde, ig)} p várható`;
      // Korábbi napról csúszó, még el nem ért megálló (ugyanaz a szó, mint az eltérés-sávban).
      const csuszik = !!f.csuszik && !kesz && !erk;
      if (!elteres && csuszik) elteres = "csúszik";

      // A mostani / következő megállónál a cég és a helyszíni kontakt is kell.
      let ceg: string | null = null;
      let kNev: string | null = null;
      let tel: string | null = null;
      if (allapot === "most" || allapot === "kovetkezo") {
        const azonosTipus = f.megallok.filter((x) => x.tipus === g.tipus);
        const r = megalloReszlete(f.megallo_reszletek, g.tipus, azonosTipus.indexOf(g), azonosTipus.length, g.cim_nyers);
        ceg = r?.ceg ?? null;
        kNev = kontaktNev(r?.kontakt);
        tel = kontaktTelefon(r?.kontakt);
      }

      const sor: TukorSor = {
        tipus: "megallo", fuvarId: f.id, felLe: g.tipus, varos, terv, teny, elteres, allapot,
        // Ha a kocsi már ott van, az ablak lejárta nem késés (a rakodás tart).
        kiemelt: varakozik ? "varakozik" : (!kesz && !erk && ig && ig < most) || csuszik ? "kesik" : null,
        allas, ceg, kontaktNev: kNev, telefon: tel,
      };
      rendezoIdo.set(sor, (erk ?? tav)?.getTime() ?? null);
      eredmeny.push(sor);
    }
  }

  // A különálló állások a helyükre: az első olyan megálló elé (a fuvar
  // fejléce elé, ha az az első megállója), ahová még nem érkezett meg, vagy
  // csak utána érkezett. Időrendben szúrjuk be: az azonos helyre kerülő
  // későbbi állás a korábbi mögé kerül.
  for (const a of allasok.filter((x) => !x.felhasznalva).sort((x, y) => x.kezdet.getTime() - y.kezdet.getTime())) {
    let i = eredmeny.findIndex((r) => r.tipus === "megallo" && ((rendezoIdo.get(r) ?? null) === null || rendezoIdo.get(r)! > a.kezdet.getTime()));
    if (i === -1) i = eredmeny.length;
    else if (i > 0 && eredmeny[i - 1].tipus === "fuvar") i -= 1;
    eredmeny.splice(i, 0, { tipus: "allas", allas: allasSor(a, null) });
  }
  return eredmeny;
}

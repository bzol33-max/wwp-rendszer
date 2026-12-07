// Megbízások kereső → partner info-panel (Budaházi Zoltán, 2026-12-07,
// „05 · Sötét fejsáv” terv): a partner eddigi megbízásai viszonylat + díj
// szerint összevonva — az egyformák egy sorban, darabszámmal, a különbözők
// külön sorban. Tiszta függvények, a böngésző és a teszt is használja.

import type { PartnerMegbizas } from "@/lib/fuvarozas2/partnerek";
import { cimReszek, rovidCim } from "@/lib/megbizasok/megjelenites";
import { varosNev } from "@/lib/fuvarozas/varos";
import type { KeresoIndex } from "@/lib/fuvarozas2/munkaasztal";

export type InfoMegbizas = Pick<PartnerMegbizas, "id" | "datum" | "felrako" | "lerako" | "rakott_km" | "fuvardij" | "penznem" | "szamla_szam" | "fizetve">;

/**
 * Mit mutat az adatlap (2026-12-07, „mindenre ez a részletes adatlap jöjjön be”):
 * partner (a cég-, fuvar- és szám-javaslatból; fuvarnál/számnál az a megbízás
 * kiemelve), egy partnerhez nem párosított név, egy város vagy egy kocsi.
 */
export type AdatlapCel =
  | { tipus: "partner"; id: string; kiemelt?: string }
  | { tipus: "nev"; nev: string; kiemelt?: string }
  | { tipus: "varos"; nev: string }
  | { tipus: "kocsi"; kod: string; cimke: string };

export function celKulcs(c: AdatlapCel): string {
  return c.tipus === "partner" ? `p:${c.id}` : c.tipus === "kocsi" ? `k:${c.kod}` : `${c.tipus[0]}:${c.nev.toLowerCase()}`;
}

/** A bal oszlop kijelöléséhez: a kiemelt megbízással együtt (ugyanannak a partnernek két fuvarja két külön elem). */
export function celAktivKulcs(c: AdatlapCel): string {
  return `${celKulcs(c)}${"kiemelt" in c && c.kiemelt ? `#${c.kiemelt}` : ""}`;
}

/**
 * Csupa nagybetűs hely („SOPRON”, „BUDAPEST X”) szóonként nagy kezdőbetűvel,
 * hogy ne legyen külön sor a „Sopron”-tól. A vegyes írásmód (BMW HU Plant) marad.
 */
export function szepHely(s: string): string {
  return /\p{Ll}/u.test(s) || !/\p{Lu}{2}/u.test(s) ? s : s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_, e: string, b: string) => e + b.toUpperCase());
}

/** Az adatlap végpontjának lekérdezése egy célhoz. */
export function celLekeres(c: AdatlapCel): string {
  const p = new URLSearchParams(c.tipus === "partner" ? { id: c.id } : c.tipus === "nev" ? { nev: c.nev } : c.tipus === "varos" ? { varos: c.nev } : { kocsi: c.kod });
  return `/api/fuvarozas2/partner-info?${p}`;
}

/**
 * Egy kereső-javaslatból az adatlap célja. A hónap-javaslat (és ami nem
 * köthető cégre, városra, kocsira) null: arra a régi teljes keresés megy.
 */
export function celJavaslatbol(index: KeresoIndex, csoport: string, e: { cimke: string; q: string; partnerId?: string }): AdatlapCel | null {
  if (csoport === "Cég") return e.partnerId ? { tipus: "partner", id: e.partnerId } : { tipus: "nev", nev: e.q };
  if (csoport === "Város") return { tipus: "varos", nev: e.q };
  if (csoport === "Kocsi") return { tipus: "kocsi", kod: e.q, cimke: e.cimke };
  if (csoport === "Szám") {
    const fuvarId = index.szamFuvar?.[e.q.trim().toLowerCase()];
    const f = fuvarId ? index.fuvarok.find((x) => x.id === fuvarId) : undefined;
    return f ? celFuvarbol(f) : null;
  }
  return null;
}

/** Egy fuvar-javaslatból: a megbízója (partner, vagy ha nincs párosítva, a neve), a fuvar kiemelve. */
export function celFuvarbol(f: { id: string; partnerId?: string; ceg?: string }): AdatlapCel | null {
  if (f.partnerId) return { tipus: "partner", id: f.partnerId, kiemelt: f.id };
  if (f.ceg?.trim()) return { tipus: "nev", nev: f.ceg.trim(), kiemelt: f.id };
  return null;
}

/** Egy megbízás a város / kocsi / név szerinti adatlapon: a cégével és a kocsijával. */
export type CsoportMegbizas = InfoMegbizas & { partner_id: string | null; ceg: string; jarmu_kod: string | null; jelleg: "ber" | "sajat" };

/** A sorok közül a célhoz tartozók (város: bármelyik megálló városa; kocsi: a kocsi kódja; név: megbízó vagy „kitől”). */
export function celSorai<T extends { felrako: string | null; lerako: string | null; jarmu_kod: string | null; partner_nev: string | null; kitol: string | null }>(sorok: T[], cel: AdatlapCel): T[] {
  if (cel.tipus === "varos") {
    const v = normal(cel.nev);
    return sorok.filter((s) => [...cimReszek(s.felrako), ...cimReszek(s.lerako)].some((c) => normal(varosNev(c)) === v || normal(c) === v));
  }
  if (cel.tipus === "kocsi") return sorok.filter((s) => s.jarmu_kod != null && normal(s.jarmu_kod) === normal(cel.kod));
  if (cel.tipus === "nev") {
    const n = normal(cel.nev);
    return sorok.filter((s) => normal(s.partner_nev) === n || normal(s.kitol) === n);
  }
  return [];
}

/** Cégenkénti összesítés az adatlap közép-oszlopához: legtöbb megbízás elöl. */
export function cegOsszesito(sorok: Pick<CsoportMegbizas, "partner_id" | "ceg">[]): { ceg: string; partner_id: string | null; db: number }[] {
  const m = new Map<string, { ceg: string; partner_id: string | null; db: number }>();
  for (const s of sorok) {
    const k = s.partner_id ? `p${s.partner_id}` : `n${normal(s.ceg)}`;
    const x = m.get(k) ?? { ceg: s.ceg, partner_id: s.partner_id, db: 0 };
    x.db++;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.db - a.db || a.ceg.localeCompare(b.ceg, "hu"));
}

export type ViszonylatCsoport = {
  kulcs: string;
  /** Város / kocsi szerinti adatlapon a cég is a csoport része. */
  ceg?: string;
  felrako: string;
  lerako: string;
  /** A legutóbbi megbízás teljes felrakó/lerakó címe (súgónak). */
  cim: string;
  fuvardij: number | null;
  penznem: string;
  /** Az első ismert rakott km a csoportban (a legutóbbi megbízásé, ha van). */
  km: number | null;
  /** Ft/km (vagy €/km): díj ÷ km; forint egészre, deviza két tizedesre. */
  perKm: number | null;
  utolso: string | null;
  /** Legújabb elöl. */
  megbizasok: InfoMegbizas[];
};

const normal = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Csoportosítás viszonylat (felrakó → lerakó VÁROS, a teljes címből a közös
 * rovidCim/varosNev-vel — „9463 Sopronhorpács, Fő u. 68.” = „Sopronhorpács”)
 * és díj szerint; a nagyobb csoport, azon belül a frissebb elöl. */
export function viszonylatCsoportok(sorok: (InfoMegbizas & { ceg?: string })[]): ViszonylatCsoport[] {
  const map = new Map<string, ViszonylatCsoport>();
  const rendezett = [...sorok].sort((a, b) => (b.datum ?? "").localeCompare(a.datum ?? "") || Number(b.id) - Number(a.id));
  for (const s of rendezett) {
    const penznem = s.penznem || "Ft";
    const fel = s.felrako?.trim() ? szepHely(rovidCim(s.felrako)) : "?";
    const le = s.lerako?.trim() ? szepHely(rovidCim(s.lerako)) : "?";
    const kulcs = `${s.ceg != null ? `${normal(s.ceg)}|` : ""}${normal(fel)}→${normal(le)}|${s.fuvardij ?? "-"}|${penznem}`;
    let cs = map.get(kulcs);
    if (!cs) {
      cs = { kulcs, ceg: s.ceg, felrako: fel, lerako: le, cim: `${s.felrako?.trim() || "?"} → ${s.lerako?.trim() || "?"}`, fuvardij: s.fuvardij, penznem, km: null, perKm: null, utolso: s.datum, megbizasok: [] };
      map.set(kulcs, cs);
    }
    cs.megbizasok.push(s);
    if (cs.km == null && s.rakott_km != null && s.rakott_km > 0) cs.km = Math.round(s.rakott_km);
  }
  // Forintnál egészre, devizánál két tizedesre (Duvenbeck: 1,71 €/km — egészre kerekítve „2” lenne).
  for (const cs of map.values()) cs.perKm = cs.km && cs.fuvardij ? (cs.penznem === "Ft" ? Math.round(cs.fuvardij / cs.km) : Math.round((cs.fuvardij / cs.km) * 100) / 100) : null;
  return [...map.values()].sort((a, b) => b.megbizasok.length - a.megbizasok.length || (b.utolso ?? "").localeCompare(a.utolso ?? ""));
}

/** Telefonszám a `tel:` linkhez: csak számjegy és vezető +; a 06-os belföldi alakból +36. */
export function telHref(telefon: string): string {
  let t = telefon.replace(/[^\d+]/g, "");
  if (t.startsWith("06")) t = `+36${t.slice(2)}`;
  return `tel:${t}`;
}

/** A partner fő pénzneme: amelyikben a legtöbb díjas megbízása van (döntetlennél a forint). */
export function fopenznem(sorok: Pick<InfoMegbizas, "fuvardij" | "penznem">[]): string {
  const db = new Map<string, number>();
  for (const s of sorok) if (s.fuvardij) db.set(s.penznem || "Ft", (db.get(s.penznem || "Ft") ?? 0) + 1);
  return [...db.entries()].sort((a, b) => b[1] - a[1] || Number(b[0] === "Ft") - Number(a[0] === "Ft"))[0]?.[0] ?? "Ft";
}

// Megbízások kereső → partner info-panel (Budaházi Zoltán, 2026-12-07,
// „05 · Sötét fejsáv” terv): a partner eddigi megbízásai viszonylat + díj
// szerint összevonva — az egyformák egy sorban, darabszámmal, a különbözők
// külön sorban. Tiszta függvények, a böngésző és a teszt is használja.

import type { PartnerMegbizas } from "@/lib/fuvarozas2/partnerek";
import { rovidCim } from "@/lib/megbizasok/megjelenites";

export type InfoMegbizas = Pick<PartnerMegbizas, "id" | "datum" | "felrako" | "lerako" | "rakott_km" | "fuvardij" | "penznem" | "szamla_szam" | "fizetve">;

export type ViszonylatCsoport = {
  kulcs: string;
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
export function viszonylatCsoportok(sorok: InfoMegbizas[]): ViszonylatCsoport[] {
  const map = new Map<string, ViszonylatCsoport>();
  const rendezett = [...sorok].sort((a, b) => (b.datum ?? "").localeCompare(a.datum ?? "") || Number(b.id) - Number(a.id));
  for (const s of rendezett) {
    const penznem = s.penznem || "Ft";
    const fel = s.felrako?.trim() ? rovidCim(s.felrako) : "?";
    const le = s.lerako?.trim() ? rovidCim(s.lerako) : "?";
    const kulcs = `${normal(fel)}→${normal(le)}|${s.fuvardij ?? "-"}|${penznem}`;
    let cs = map.get(kulcs);
    if (!cs) {
      cs = { kulcs, felrako: fel, lerako: le, cim: `${s.felrako?.trim() || "?"} → ${s.lerako?.trim() || "?"}`, fuvardij: s.fuvardij, penznem, km: null, perKm: null, utolso: s.datum, megbizasok: [] };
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

// Nettó / bruttó (2026-12-08, Zoltán: „mi bruttó mi nettó, egységes legyen”).
//
// A Fuvarozás MINDEN pénzösszege NETTÓ: a fuvardíj (megbízás), a számlák, a
// Timocom-árak nettók, és a cég általános áfa-alany (adószám …-2-…), a gázolaj és
// az útdíj áfáját visszaigényli — ezért a költség is nettóval számít, különben az
// önköltség és az árlétra ~27%-kal túl magas, az eredmény túl alacsony.
//
// Bruttó forrásaink (és itt váltjuk nettóra): a NAV gázolajár és a tankolási
// kedvezmény (kútár), az Oplusz tankolási bizonylat („vásárlás összege”), a HU-GO
// portál-export összege (ha nincs benne nettó oszlop), és a régi, bruttó útdíjjal
// tárolt kalkulációk (a `netto` jelölés nélküliek). Tiszta modul, teszt:
// scripts/teszt-afa.ts.

/** A gázolaj és a HU-GO útdíj áfakulcsa. */
export const AFA_KULCS = 0.27;
const SZORZO = 1 + AFA_KULCS;

/** Bruttóból nettó, egész forintra kerekítve. */
export function nettoFt(bruttoFt: number): number {
  return Math.round(bruttoFt / SZORZO);
}

/** Nettó gázolajár Ft/l: (NAV bruttó − bruttó kedvezmény) / 1,27, egy tizedesre. */
export function nettoGazolajAr(navBruttoFtL: number, kedvezmenyBruttoFtL: number): number {
  return Math.round(((navBruttoFtL - kedvezmenyBruttoFtL) / SZORZO) * 10) / 10;
}

/** SQL-kifejezés: egy tárolt kalkuláció (fuvar_kalkulacio.eredmeny) Ft-mezője nettóban — a `netto` jelölés nélküli régiek bruttók. */
export function sqlKalkulacioNetto(mezo: string, oszlop = "eredmeny"): string {
  return `(case when (${oszlop}->>'netto') = 'true' then (${oszlop}->>'${mezo}')::float8 else (${oszlop}->>'${mezo}')::float8 / ${SZORZO} end)`;
}

/** Egy tárolt kalkuláció útdíja és gázolajára nettóban (a régi, `netto` nélküli eredmények bruttók). */
export function kalkulacioNettoErtekek(e: { netto?: boolean; rakottUtdijFt: number; utdijFt: number; gazolaj: { ar: number } }): { rakottUtdijFt: number; utdijFt: number; gazolajAr: number } {
  if (e.netto) return { rakottUtdijFt: e.rakottUtdijFt, utdijFt: e.utdijFt, gazolajAr: e.gazolaj.ar };
  return { rakottUtdijFt: nettoFt(e.rakottUtdijFt), utdijFt: nettoFt(e.utdijFt), gazolajAr: Math.round((e.gazolaj.ar / SZORZO) * 10) / 10 };
}

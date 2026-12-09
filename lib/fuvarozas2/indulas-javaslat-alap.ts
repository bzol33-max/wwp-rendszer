// Indulási hely javaslat a kalkulátorhoz (2026-12-09, Zoltán: „építs logikát, hogy az az
// ajánlat melyik kocsihoz tartozik, az hol fog végezni, és az legyen benne a számításban”).
//
// Bemenet: kocsinként hol és mikor végez a jelenlegi terve szerint (a Tervezés hét-ütemtervéből,
// lásd indulas-javaslat.ts), és az ajánlat első felrakója + felrakási napja. A javasolt kocsi:
// az, amelyik a felrakás napjáig végez, és a végzés helye a legközelebb van a felrakóhoz.
// A légvonal CSAK a sorrendhez kell — a kalkulátor a valódi üres km-t a HU-GO-val számolja.
// Tiszta modul (nincs I/O, nincs Date.now()), teszt: scripts/teszt-indulas-javaslat.ts.

export type Pont = { lat: number; lon: number };

export type KocsiVegzes = {
  kod: string;
  sofor: string;
  /** A végzés napja ("YYYY-MM-DD") és ideje ("HH:MM" vagy null). */
  nap: string;
  ido: string | null;
  /** Hol végez: az utolsó tervezett lerakó, fuvar nélkül a telephely. */
  varos: string;
  pont: Pont | null;
  /** Igaz, ha nincs tervezett fuvara (a telephelyről számolunk) — pl. a még nem dolgozó kocsi. */
  telephelyen: boolean;
};

export type IndulasJavaslat = KocsiVegzes & { javasolt: boolean; kesik: boolean };

/** Légvonal km (haversine) — csak rangsoroláshoz. */
export function legvonalKm(a: Pont, b: Pont): number {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A kocsik sorrendje a javaslathoz: előbb akik a felrakás napjáig végeznek (kesik: false),
 * köztük előbb akiknek van tervezett fuvara, majd a felrakóhoz légvonalban legközelebbi.
 * Az első (ha végez időben) a javasolt.
 */
export function rangsorol(vegzesek: KocsiVegzes[], felrako: Pont | null, felrakasNap: string | null): IndulasJavaslat[] {
  const sorok = vegzesek.map((v) => ({
    v,
    kesik: felrakasNap != null && v.nap > felrakasNap,
    tav: felrako && v.pont ? legvonalKm(v.pont, felrako) : Number.POSITIVE_INFINITY,
  }));
  sorok.sort((a, b) =>
    Number(a.kesik) - Number(b.kesik)
    || Number(a.v.telephelyen) - Number(b.v.telephelyen)
    || a.tav - b.tav
    || a.v.kod.localeCompare(b.v.kod));
  return sorok.map((s, i) => ({ ...s.v, kesik: s.kesik, javasolt: i === 0 && !s.kesik }));
}

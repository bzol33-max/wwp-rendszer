// Előre rakodás gyanúja — tiszta rész (teszt: scripts/teszt-elore-rakodas.ts).
// 2026-12-05: Gergő pénteken megrakodott a hétfőre tervezett #466 fuvarra; a rendszer nem tudott róla,
// és hétfőre üres ráállást + rakodást tervezett. Automatikusan NEM jelölünk (a felrakó sokszor a saját
// telep, ahol a kocsi rakodás nélkül is megáll) — csak kérdezünk a „Rám vár” sorban.

export type AllasSzakasz = { tipus: string; kezdet?: Date; veg?: Date; idotartamSec?: number; lat?: number; lon?: number };

const R = 6371;
function tavKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const f = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(f(b.lat - a.lat) / 2) ** 2 + Math.cos(f(a.lat)) * Math.cos(f(b.lat)) * Math.sin(f(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Rakodásnak látszó állás: legalább 15 perc, legfeljebb 5 óra (a hosszabb éjszakai / hétvégi parkolás). */
export const RAKODAS_MIN_SEC = 15 * 60;
export const RAKODAS_MAX_SEC = 5 * 3600;
/** Ennyire közel kell állnia a felrakó koordinátájához — ugyanaz a 2 km, amivel a GPS-figyelő is egyeztet (idovonal.ts CIM_TAVOLSAG_KM); a 600 m élesben nem találta meg Gergő pénteki rakodását (#466). */
export const FELRAKO_SUGAR_KM = 2;

/** A kocsi legutóbbi, rakodásnak látszó állása a felrakónál `tol` óta — vagy null. */
export function felrakonalAllt(szakaszok: AllasSzakasz[], felrako: { lat: number; lon: number }, tol: Date): { kezdet: Date; veg: Date } | null {
  let talalat: { kezdet: Date; veg: Date } | null = null;
  for (const s of szakaszok) {
    if (s.tipus !== "allas" || !s.kezdet || !s.veg || s.lat == null || s.lon == null) continue;
    const sec = s.idotartamSec ?? (s.veg.getTime() - s.kezdet.getTime()) / 1000;
    if (sec < RAKODAS_MIN_SEC || sec > RAKODAS_MAX_SEC || s.veg < tol) continue;
    if (tavKm({ lat: s.lat, lon: s.lon }, felrako) > FELRAKO_SUGAR_KM) continue;
    if (!talalat || s.veg > talalat.veg) talalat = { kezdet: s.kezdet, veg: s.veg };
  }
  return talalat;
}

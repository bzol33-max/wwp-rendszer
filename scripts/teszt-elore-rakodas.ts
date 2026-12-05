// Előre rakodás gyanúja: rakodásnak látszó állás a felrakónál (2026-12-05).
// Futtatás: npx tsx scripts/teszt-elore-rakodas.ts
import { felrakonalAllt, type AllasSzakasz } from "../lib/fuvarozas2/elore-rakodas-alap";

let ok = 0, hiba = 0;
function t(nev: string, felt: boolean) { if (felt) ok++; else { hiba++; console.error("HIBA:", nev); } }

const FEL = { lat: 47.9495, lon: 21.7244 }; // Nyíregyháza
const d = (s: string) => new Date(s);
const allas = (kezdet: string, veg: string, lat = FEL.lat, lon = FEL.lon): AllasSzakasz => ({ tipus: "allas", kezdet: d(kezdet), veg: d(veg), idotartamSec: (d(veg).getTime() - d(kezdet).getTime()) / 1000, lat, lon });
const tol = d("2026-12-02T12:00:00Z");

t("1 óra a felrakónál → találat", felrakonalAllt([allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z")], FEL, tol)?.veg.toISOString() === "2026-12-04T12:00:00.000Z");
t("5 perc megállás → nem", felrakonalAllt([allas("2026-12-04T11:00:00Z", "2026-12-04T11:05:00Z")], FEL, tol) === null);
t("éjszakai parkolás (14 óra) → nem", felrakonalAllt([allas("2026-12-03T17:00:00Z", "2026-12-04T07:00:00Z")], FEL, tol) === null);
t("3 km-rel arrébb → nem", felrakonalAllt([allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z", FEL.lat + 0.03)], FEL, tol) === null);
t("1,5 km-re → találat", felrakonalAllt([allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z", FEL.lat + 0.0135)], FEL, tol) !== null);
t("400 m-re → találat", felrakonalAllt([allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z", FEL.lat + 0.0035)], FEL, tol) !== null);
t("a visszatekintés előtt → nem", felrakonalAllt([allas("2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z")], FEL, tol) === null);
t("vezetés-szakasz → nem", felrakonalAllt([{ ...allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z"), tipus: "vezetes" }], FEL, tol) === null);
t("több állás: a legutóbbi", felrakonalAllt([allas("2026-12-03T08:00:00Z", "2026-12-03T09:00:00Z"), allas("2026-12-04T11:00:00Z", "2026-12-04T12:00:00Z")], FEL, tol)?.kezdet.toISOString() === "2026-12-04T11:00:00.000Z");
console.log(`teszt-elore-rakodas: ${ok} ok, ${hiba} hiba`);
if (hiba) process.exit(1);

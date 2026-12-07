// Megbízások kereső → partner info-panel csoportosítás (lib/fuvarozas2/partner-info.ts).
// Futtatás: npx tsx scripts/teszt-partner-info.ts

import { fopenznem, telHref, viszonylatCsoportok, type InfoMegbizas } from "@/lib/fuvarozas2/partner-info";

let ok = 0, bad = 0;
function eq(nev: string, kapott: unknown, vart: unknown) {
  if (JSON.stringify(kapott) === JSON.stringify(vart)) ok++;
  else { bad++; console.log(`  HIBA  ${nev}\n    várt:   ${JSON.stringify(vart)}\n    kapott: ${JSON.stringify(kapott)}`); }
}

const m = (id: string, datum: string, felrako: string, lerako: string, fuvardij: number | null, km: number | null = null): InfoMegbizas =>
  ({ id, datum, felrako, lerako, fuvardij, penznem: "Ft", rakott_km: km, szamla_szam: null, fizetve: null });

const cs = viszonylatCsoportok([
  m("21", "2026-08-18", "Sopronhorpács", "Budapest", 125000, 229),
  m("314", "2026-10-13", "Sopronhorpács", "Budapest", 125000, 235),
  m("84", "2026-09-08", "Sopronhorpács ", "budapest", 125000, null),
  m("33", "2026-08-05", "Sopronhorpács", "Budapest", 120000, 229),
  m("305", "2026-10-01", "Debrecen", "Kiskunfélegyháza", 30000, 238),
  m("63", "2026-07-08", "Sopronhorpács", "Budapest", 120000, null),
]);

eq("csoportok száma: azonos viszonylat, más díj külön", cs.length, 3);
eq("legnagyobb csoport elöl", cs[0].megbizasok.map((x) => x.id), ["314", "84", "21"]);
eq("kis- és nagybetű, szóköz nem számít", cs[0].megbizasok.length, 3);
eq("km a legutóbbi ismertből", cs[0].km, 235);
eq("Ft/km kerekítve", cs[0].perKm, 532);
eq("utolsó dátum a legújabb", cs[0].utolso, "2026-10-13");
eq("120 000-es csoport", [cs[1].fuvardij, cs[1].megbizasok.length], [120000, 2]);
eq("egyedi sor a végén", cs[2].megbizasok.map((x) => x.id), ["305"]);
eq("km nélkül nincs Ft/km", viszonylatCsoportok([m("1", "2026-01-01", "A", "B", 1000)])[0].perKm, null);
eq("díj nélküli sor is csoport", viszonylatCsoportok([m("1", "2026-01-01", "A", "B", null), m("2", "2026-01-02", "A", "B", null)]).length, 1);

const cim = viszonylatCsoportok([
  m("1", "2026-09-01", "9463 Sopronhorpács,Fő u.68 2 sz porta", "1186 Budapest,Közdűlő u.1-3", 125000),
  m("2", "2026-09-02", "PPF Kft, 9463 Sopronhorpács, Fő u. 68., 2. sz. porta", "Budapest", 125000),
]);
eq("teljes cím városra vonva, összevonva", [cim.length, cim[0].felrako, cim[0].lerako], [1, "Sopronhorpács", "Budapest"]);
eq("súgóban a legutóbbi teljes cím", cim[0].cim, "PPF Kft, 9463 Sopronhorpács, Fő u. 68., 2. sz. porta → Budapest");

const eur = (id: string, dij: number, km: number): InfoMegbizas => ({ ...m(id, "2026-09-15", "Papa", "Debrecen", dij, km), penznem: "EUR" });
eq("deviza km-díj két tizedesre", viszonylatCsoportok([eur("130", 710, 416)])[0].perKm, 1.71);
eq("fő pénznem: a több díjas megbízásé", fopenznem([eur("1", 1, 1), eur("2", 1, 1), m("3", "2026-01-01", "A", "B", 5)]), "EUR");
eq("fő pénznem: döntetlennél forint", fopenznem([eur("1", 1, 1), m("3", "2026-01-01", "A", "B", 5)]), "Ft");
eq("fő pénznem: díj nélkül forint", fopenznem([]), "Ft");

eq("tel: nemzetközi", telHref("+36 20 275 0191"), "tel:+36202750191");
eq("tel: 06-os alak", telHref("06 20 355-8797"), "tel:+36203558797");

console.log(`partner-info: ${ok} ok, ${bad} hiba`);
if (bad) process.exit(1);

// Indulási hely javaslat (lib/fuvarozas2/indulas-javaslat-alap.ts). Futtatás: npx tsx scripts/teszt-indulas-javaslat.ts
import { legvonalKm, rangsorol, type KocsiVegzes } from "@/lib/fuvarozas2/indulas-javaslat-alap";

let ok = 0, bad = 0;
function eq(nev: string, kapott: unknown, vart: unknown) {
  if (JSON.stringify(kapott) === JSON.stringify(vart)) ok++;
  else { bad++; console.log(`  HIBA  ${nev}\n    várt:   ${JSON.stringify(vart)}\n    kapott: ${JSON.stringify(kapott)}`); }
}

const GYOR = { lat: 47.68, lon: 17.64 };
const TOMPALADONY = { lat: 47.38, lon: 16.89 };
const EBES = { lat: 47.47, lon: 21.49 };
const SZAKOLY = { lat: 47.77, lon: 21.91 };
const v = (kod: string, nap: string, varos: string, pont: typeof GYOR | null, telephelyen = false): KocsiVegzes =>
  ({ kod, sofor: kod, nap, ido: "10:00", varos, pont, telephelyen });

const kocsik = [v("GERGO", "2026-12-09", "Ebes", EBES), v("MICO", "2026-12-09", "Tompaládony", TOMPALADONY), v("JANI", "2026-12-09", "Szakoly", SZAKOLY, true)];

let r = rangsorol(kocsik, GYOR, "2026-12-10");
eq("Győr felrakóhoz Micó (Tompaládony) a javasolt", r[0].kod, "MICO");
eq("csak egy javasolt", r.filter((x) => x.javasolt).length, 1);
eq("a telephelyen álló (fuvar nélküli) a végére", r[r.length - 1].kod, "JANI");

r = rangsorol([v("MICO", "2026-12-12", "Tompaládony", TOMPALADONY), v("GERGO", "2026-12-09", "Ebes", EBES)], GYOR, "2026-12-10");
eq("aki a felrakás napja után végez, hátra kerül", r[0].kod, "GERGO");
eq("késő kocsi jelölve", r[1].kesik, true);

r = rangsorol([v("MICO", "2026-12-12", "Tompaládony", TOMPALADONY)], GYOR, "2026-12-10");
eq("ha mindenki késik, nincs javasolt", r[0].javasolt, false);

r = rangsorol(kocsik, GYOR, null);
eq("felrakási nap nélkül is rangsorol", r[0].kod, "MICO");

r = rangsorol(kocsik, null, "2026-12-10");
eq("felrakó pont nélkül: a tervezett fuvaros előre, kód szerint", r.map((x) => x.kod), ["GERGO", "MICO", "JANI"]);

const d = legvonalKm(EBES, SZAKOLY);
eq("légvonal Ebes–Szakoly ~40 km", d > 30 && d < 50, true);

console.log(`teszt-indulas-javaslat: ${ok} ok, ${bad} hiba`);
if (bad > 0) process.exit(1);

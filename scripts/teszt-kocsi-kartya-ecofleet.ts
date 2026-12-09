// Kocsikártya Ecofleet-mezői (2026-12-05). Futtatás: npx tsx scripts/teszt-kocsi-kartya-ecofleet.ts
import { idotartam, kartyaEcofleetbol, rakomanyTengelybol, rakottMegallokbol, tankSzint } from "@/lib/fuvarozas2/kocsi-kartya-ecofleet";

let ok = 0;
let bad = 0;
function eq(nev: string, kapott: unknown, vart: unknown) {
  if (JSON.stringify(kapott) === JSON.stringify(vart)) ok++;
  else {
    bad++;
    console.log(`  HIBA  ${nev}\n    várt:   ${JSON.stringify(vart)}\n    kapott: ${JSON.stringify(kapott)}`);
  }
}

const most = new Date("2026-12-05T19:40:00Z"); // 20:40 Budapest
// Valódi alak (anonimizált név), 2026-12-05 esti állapot.
const nmz = { objectId: 1, fuel: 770, enginestate: 0, lastEngineOnTime: "2026-12-04 14:10:27",
  tcoData: { name: "Teszt Sofőr", lastVehicle: "NMZ-492", currentState: "Pihenő", stateBeginTime: "2026-12-04 12:28:30+0000" } };
const auij = { ...nmz, objectId: 3, fuel: 1003, lastEngineOnTime: "2026-12-02 17:34:06" }; // a tachó az NMZ-é

const a = kartyaEcofleetbol(nmz, "NMZ-492", most);
eq("NMZ: tank", a.tankL, 770);
eq("NMZ: saját tachó", a.tachoSajat, true);
eq("NMZ: kártya neve", a.kartyaNev, "Teszt Sofőr");
eq("NMZ: áll mióta (helyi idő)", a.allasSzoveg, "áll 1 nap 6 ó óta");

const b = kartyaEcofleetbol(auij, "AUIJ-468", most);
eq("AUIJ: más kocsi tachója → nem saját", b.tachoSajat, false);
eq("AUIJ: kártya neve nem látszik", b.kartyaNev, null);
eq("AUIJ: tank", b.tankL, 1003);

const jar = kartyaEcofleetbol({ ...nmz, enginestate: 1, tcoData: { ...nmz.tcoData, currentState: "Vezetés", stateBeginTime: "2026-12-05 17:48:00+0000" } }, "NMZ 492", most);
eq("jár: tachó-állapot mióta", jar.allasSzoveg, "Vezetés 1 ó 52 p óta");
eq("jár, idegen tachó: csak „jár”", kartyaEcofleetbol({ ...auij, enginestate: 1 }, "AUIJ-468", most).allasSzoveg, "jár");
eq("rendszám nélkül nem köt", kartyaEcofleetbol(nmz, null, most).tachoSajat, false);
eq("hiányzó sor", kartyaEcofleetbol(null, "NMZ-492", most), { tankL: null, kartyaNev: null, tachoSajat: false, allasSzoveg: null, napKezdete: null });
eq("hiányzó tank → null, nem 0", kartyaEcofleetbol({ ...nmz, fuel: null }, "NMZ-492", most).tankL, null);

eq("időtartam 47", idotartam(47), "47 p");
eq("időtartam 190", idotartam(190), "3 ó 10 p");
eq("időtartam 2880", idotartam(2880), "2 nap");
eq("rakomány üres", rakomanyTengelybol(7154), "üres");
eq("rakomány rakott", rakomanyTengelybol(14200), "rakott");
eq("rakomány nincs adat", rakomanyTengelybol(null), null);
eq("tank piros", tankSzint(140), "piros");
eq("tank sárga", tankSzint(250), "sarga");
eq("tank rendben", tankSzint(610), null);

// Napkezdet a tachóból (2026-12-09, valódi alak).
const reggel = new Date("2026-12-09T06:18:00Z"); // 07:18 Budapest
const tco = { name: "Teszt", lastVehicle: "NMZ-492", currentState: "Vezetés", stateBeginTime: "2026-12-09 05:46:42+0000", startOfDay: "2026-12-09 04:09:42" };
eq("napkezdet: helyi idő", kartyaEcofleetbol({ ...nmz, enginestate: 1, tcoData: tco }, "NMZ-492", reggel).napKezdete?.toISOString(), "2026-12-09T03:09:42.000Z");
eq("napkezdet: idegen tachó → nincs", kartyaEcofleetbol({ ...nmz, tcoData: tco }, "AUIJ-468", reggel).napKezdete, null);
eq("napkezdet: tegnapi → nincs", kartyaEcofleetbol({ ...nmz, tcoData: { ...tco, startOfDay: "2026-12-08 04:09:42" } }, "NMZ-492", reggel).napKezdete, null);

// Rakomány a megbízásokból (2026-12-07).
const m = (fuvarId: string, felLe: string, allapot: string) => ({ tipus: "megallo", fuvarId, felLe, allapot });
eq("felrakva, lerakó hátra → rakott", rakottMegallokbol([m("466", "felrako", "kesz"), m("466", "lerako", "kovetkezo")]), "rakott");
eq("a lerakón áll → még rakott", rakottMegallokbol([m("469", "felrako", "kesz"), m("469", "lerako", "most")]), "rakott");
eq("lerakva → üres", rakottMegallokbol([m("469", "felrako", "kesz"), m("469", "lerako", "kesz")]), "üres");
eq("felrakásra megy → üres", rakottMegallokbol([m("467", "felrako", "kovetkezo"), m("467", "lerako", "hatra")]), "üres");
eq("két fuvar: az első lerakva, a második felrakva → rakott", rakottMegallokbol([m("1", "felrako", "kesz"), m("1", "lerako", "kesz"), m("2", "felrako", "kesz"), m("2", "lerako", "hatra")]), "rakott");
eq("nincs fuvar → üres", rakottMegallokbol([{ tipus: "fuvar" }]), "üres");

console.log(`\nKocsikártya Ecofleet-mezők: ${ok} rendben, ${bad} hiba`);
if (bad > 0) process.exit(1);

// „Meddig ér ma” (2026-12-09). Futtatás: npx tsx scripts/teszt-meddig-er.ts
import { legkozelebbiIndex, meddigEr, type MeddigBemenet } from "@/lib/fuvarozas2/meddig-er-alap";

let ok = 0;
let bad = 0;
function eq(nev: string, kapott: unknown, vart: unknown) {
  if (JSON.stringify(kapott) === JSON.stringify(vart)) ok++;
  else {
    bad++;
    console.log(`  HIBA  ${nev}\n    várt:   ${JSON.stringify(vart)}\n    kapott: ${JSON.stringify(kapott)}`);
  }
}

// 100 km-es egyenes (101 pont, ~1 km-enként), 100 perc menetidő → 1 perc/km.
const geo: [number, number][] = Array.from({ length: 101 }, (_, i) => [21, 47 + i / 111.195] as [number, number]);
const most = new Date("2026-12-09T13:00:00Z");
const alap: MeddigBemenet = { geometria: geo, menetPerc: 100, kozbenso: [], hatraPerc: 300, szunetigPerc: 270, muszakPerc: null, most };
const perc = (d: Date) => Math.round((d.getTime() - most.getTime()) / 60000);
const r = (b: Partial<MeddigBemenet>) => meddigEr({ ...alap, ...b });

const a = r({ hatraPerc: 120 });
eq("bőven elég: odaér", a && a.hazaer, true);
eq("odaér 100 perc múlva", a && a.hazaer ? perc(a.erkezes) : null, 100);
eq("marad 20 perc", a && a.hazaer ? a.maradPerc : null, 20);

const b = r({ hatraPerc: 60 });
eq("kevés idő: nem ér oda", b && b.hazaer, false);
eq("60 percnél fogy el", b && !b.hazaer ? perc(b.vegeIdo) : null, 60);
eq("40 km hiányzik", b && !b.hazaer ? b.hianyKm : null, 40);

const c = r({ szunetigPerc: 30, hatraPerc: 200 });
eq("szünet közben: +45 perc", c && c.hazaer ? perc(c.erkezes) : null, 145);

const d = r({ szunetigPerc: 30, hatraPerc: 200, muszakPerc: 120 });
eq("műszak vége a szünet után: nem ér oda", d && d.hazaer, false);
eq("műszak: 30 vezetés + 45 szünet + 45 vezetés", d && !d.hazaer ? perc(d.vegeIdo) : null, 120);
eq("műszak: 25 km hiányzik", d && !d.hazaer ? d.hianyKm : null, 25);

const e = r({ kozbenso: [{ index: legkozelebbiIndex(geo, geo[50]), rakodasPerc: 60 }] });
eq("közbenső rakodás: +60 perc", e && e.hazaer ? perc(e.erkezes) : null, 160);
eq("legközelebbi index", legkozelebbiIndex(geo, [21.001, 47 + 50 / 111.195]), 50);

const f = r({ szunetigPerc: 40, kozbenso: [{ index: 50, rakodasPerc: 60 }] });
eq("≥45 perces rakodás szünetnek számít (nincs külön szünet)", f && f.hazaer ? perc(f.erkezes) : null, 160 + 45);
// 40 perc után szünet kell (40 km-nél), az 50 km-es rakodás előtt → 40 + 45 + 10 + 60 + 50 = 205.

const g = r({ kezdoVarakozasPerc: 30 });
eq("a megállón még 30 perc rakodás", g && g.hazaer ? perc(g.erkezes) : null, 130);

const h = r({ hatraPerc: 0 });
eq("nincs vezetési idő: azonnal megáll", h && !h.hazaer ? h.hianyKm : null, 100);
eq("hibás bemenet: null", meddigEr({ ...alap, geometria: [geo[0]] }), null);

console.log(`\nMeddig ér ma: ${ok} rendben, ${bad} hiba`);
if (bad > 0) process.exit(1);

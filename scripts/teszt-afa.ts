// Nettó / bruttó segédek (lib/fuvarozas/afa.ts). Futtatás: npx tsx scripts/teszt-afa.ts
import { nettoFt, nettoGazolajAr, kalkulacioNettoErtekek, sqlKalkulacioNetto } from "@/lib/fuvarozas/afa";

let ok = 0, bad = 0;
function eq(nev: string, kapott: unknown, vart: unknown) {
  if (JSON.stringify(kapott) === JSON.stringify(vart)) ok++;
  else { bad++; console.log(`  HIBA  ${nev}\n    várt:   ${JSON.stringify(vart)}\n    kapott: ${JSON.stringify(kapott)}`); }
}

eq("bruttó 3275 → nettó 2579 (a HU-GO Szakoly–Debrecen példája)", nettoFt(3275), 2579);
eq("bruttó 127 → nettó 100", nettoFt(127), 100);
eq("0 → 0", nettoFt(0), 0);
eq("gázolaj: (723 − 50) / 1,27 = 529,9", nettoGazolajAr(723, 50), 529.9);
eq("nettó jelölésű kalkuláció változatlan", kalkulacioNettoErtekek({ netto: true, rakottUtdijFt: 1000, utdijFt: 1200, gazolaj: { ar: 530 } }), { rakottUtdijFt: 1000, utdijFt: 1200, gazolajAr: 530 });
eq("régi (bruttó) kalkuláció nettóra", kalkulacioNettoErtekek({ rakottUtdijFt: 3275, utdijFt: 3275, gazolaj: { ar: 673 } }), { rakottUtdijFt: 2579, utdijFt: 2579, gazolajAr: 529.9 });
eq("SQL: régi sor osztva 1,27-tel", sqlKalkulacioNetto("rakottUtdijFt").includes("/ 1.27"), true);
eq("SQL: másik oszlopnév", sqlKalkulacioNetto("rakottUtdijFt", "k.eredmeny").includes("k.eredmeny->>'netto'"), true);

console.log(`teszt-afa: ${ok} ok, ${bad} hiba`);
if (bad > 0) process.exit(1);

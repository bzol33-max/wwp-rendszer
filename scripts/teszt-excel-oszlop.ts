// Az Excel-megbízás oszlopos szövege és az „Ua.” ellenőrzés (2026-12-05, Endo-Star #453/#468).
// Futtatás: npx tsx scripts/teszt-excel-oszlop.ts
import * as XLSX from "xlsx";
import { EXCEL_OSZLOP_FEJ, excelMegbizasnakLatszik, excelSzovege, excelUaKifogas } from "../lib/fuvarozas/import/excel";

let ok = 0, hiba = 0;
function t(nev: string, felt: boolean) { if (felt) ok++; else { hiba++; console.error("HIBA:", nev); } }

const sorok: unknown[][] = [
  ["SZÁLLÍTÁSI MEGBÍZÁS"],
  ["Feladó neve:", "", "", "", "", "Fuvarozó neve:", "Well worn Pallet Kft."],
  ["Minta-Feladó Kft.", "", "", "", "", "", "4234 Szakoly , Rákóczi út 26"],
  ["4541 Nyírjákó , Fermentáló üzem"],
  ["Minta Béla 30/000-0000", "", "", "", "", "Kapcsolattartó neve tel. Száma:"],
  ["Felrakóhely neve, címe", "", "Ua.", "", "", "Rendeltetési hely neve, címe"],
  ["", "", "", "", "", "Szamosszeg , Nagydobosi út 1-2 Minta Pál 30/111-1111"],
  ["Rakodás.", "2026-12-07", "", "", "", "Mátészalka , Régi telep , Jármi út"],
  ["Fogadási időpont( nap, óra )"],
  ["Hétfő-Péntek,: 6.00-15.30"],
];
const lap = XLSX.utils.aoa_to_sheet(sorok);
const fuzet = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(fuzet, lap, "Sheet1");
const buffer = XLSX.write(fuzet, { type: "buffer", bookType: "xlsx" }) as Buffer;

(async () => {
  const sz = await excelSzovege(buffer);
  const [sima, oszlopos] = sz.split(EXCEL_OSZLOP_FEJ);
  t("van oszlopos rész", !!oszlopos);
  t("a sima rész változatlan alakú", sima.includes("Felrakóhely neve, címe | Ua. | Rendeltetési hely neve, címe"));
  t("a fejléc oszlopai", oszlopos.includes("[A] Felrakóhely neve, címe | [C] Ua. | [F] Rendeltetési hely neve, címe"));
  t("Szamosszeg a rendeltetési hasábban", oszlopos.includes("[F] Szamosszeg , Nagydobosi út 1-2"));
  t("Mátészalka a rendeltetési hasábban", /\[A\] Rakodás\. \| \[B\] [^|]+ \| \[F\] Mátészalka/.test(oszlopos));
  t("megbízásnak látszik", excelMegbizasnakLatszik(sz));
  t("Ua.: rossz felrakó → kifogás", /Nyírjákó/.test(excelUaKifogas(sz, "Szamosszeg, Nagydobosi út 1-2") ?? ""));
  t("Ua.: jó felrakó → nincs kifogás", excelUaKifogas(sz, "4541 Nyírjákó, Fermentáló üzem") === null);
  t("Ua.: ékezet nélkül is jó", excelUaKifogas(sz, "NYIRJAKO kulterulet") === null);
  t("nincs Ua. → nincs kifogás", excelUaKifogas(sz.replace(/Ua\./g, "Valami utca 1."), "Szamosszeg") === null);
  t("nem táblázat → nincs kifogás", excelUaKifogas("Felrakás: Budapest\nLerakás: Győr", "Budapest") === null);
  console.log(`teszt-excel-oszlop: ${ok} ok, ${hiba} hiba`);
  if (hiba) process.exit(1);
})();

// A Trans-Sped Kft. (InnoManagement) megbízásának determinisztikusan
// olvasható mezője: a hivatkozási szám.
//
// Miért kell: az irat tetején "Referencia szám: N/A" áll, a megbízás valódi
// száma pedig "Fuvarfeladat száma: 59913" néven CSAK az oldalak élőfejében
// szerepel (minden oldalon). A nyelvi modell a "Referencia szám"-ot nézte
// hivatkozásnak, és üresen hagyta a pozíciószámot (74912_1795537498_order.pdf,
// Környe–Debrecen, 2026-11-24). A fájlnév első száma (74912) NEM a megbízás
// száma — abból nem olvasható ki.
//
// A minta címkéhez horgonyzott, szóközre/sortörésre érzéketlen (\s*). Ha nem
// illeszkedik, a mező kimarad, és a nyelvi modell tippje él — tehát eltérő
// tördelésnél legfeljebb a régi viselkedés marad, sort nem veszítünk.
//
// NEM "use server" fájl — sima segédmodul, tesztből is hívható.

import type { KivontFuvar } from "./ellenorzes";

const FUVARFELADAT_SZAMA = /Fuvarfeladat\s+sz[áa]ma\s*:?\s*(\d{3,10})(?!\d)/gi;

export function kivonTransSpedMezoket(nyersSzoveg: string): Partial<KivontFuvar> {
  const szamok = new Set<string>();
  for (const talalat of nyersSzoveg.normalize("NFC").matchAll(FUVARFELADAT_SZAMA)) szamok.add(talalat[1]);
  // Az élőfej minden oldalon ugyanazt a számot írja. Ha kétféle szám áll a
  // címke után, nem tippelünk — marad a modell értéke és a kézi ellenőrzés.
  if (szamok.size !== 1) return {};
  return { pozicioszam: [...szamok][0] };
}

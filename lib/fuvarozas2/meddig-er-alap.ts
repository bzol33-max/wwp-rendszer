// „Meddig ér ma” — tiszta számítás, hálózat és DB nélkül (2026-12-09).
// Egy útvonal-geometrián (HU-GO) végigvezeti a kocsit a tachó szerint ma még
// vezethető idővel: kötelező 45 perces szünet 4,5 óra után, a műszak vége,
// és a közbenső megállók rakodási ideje. Ahol elfogy az idő, ott „megáll”.
// A menetidő a HU-GO ideje × tanult szorzó, a km mentén egyenletesen elosztva.

export const SZUNET_UTAN_PERC = 270;
export const SZUNET_PERC = 45;

export type MeddigBemenet = {
  /** [lon, lat] pontok, a kocsi helyétől a célig. */
  geometria: [number, number][];
  /** A teljes út menetideje percben (HU-GO × szorzó). */
  menetPerc: number;
  /** Közbenső megállók: a geometria indexe (legközelebbi pont) és a rakodás perce. */
  kozbenso: { index: number; rakodasPerc: number }[];
  /** Ma még vezethető perc (tachó drivetimeLeftDay). */
  hatraPerc: number;
  /** A következő kötelező szünetig vezethető perc (tachó nextDrivingBreak); null: nem ismert → 4,5 óra. */
  szunetigPerc: number | null;
  /** A műszakból hátralévő perc (tachó remainingShiftTime); null: nincs korlát. */
  muszakPerc: number | null;
  /** Indulás előtti hátralévő rakodás/várakozás percben (a kocsi most a megállón áll). */
  kezdoVarakozasPerc?: number;
  most: Date;
};

export type MeddigEredmeny =
  | { hazaer: true; erkezes: Date; maradPerc: number; osszKm: number }
  | { hazaer: false; vegeIdo: Date; pont: [number, number]; hianyKm: number; osszKm: number };

export function tavKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A geometria legközelebbi pontjának indexe (közbenső megálló helye az útvonalon). */
export function legkozelebbiIndex(geometria: [number, number][], pont: [number, number]): number {
  let legjobb = 0;
  let min = Infinity;
  for (let i = 0; i < geometria.length; i++) {
    const d = tavKm(geometria[i], pont);
    if (d < min) { min = d; legjobb = i; }
  }
  return legjobb;
}

export function meddigEr(b: MeddigBemenet): MeddigEredmeny | null {
  const g = b.geometria;
  if (g.length < 2 || !(b.menetPerc > 0) || !(b.hatraPerc >= 0)) return null;
  const kum = [0];
  for (let i = 1; i < g.length; i++) kum.push(kum[i - 1] + tavKm(g[i - 1], g[i]));
  const osszKm = kum[kum.length - 1];
  if (!(osszKm > 0)) return null;
  const percPerKm = b.menetPerc / osszKm;
  const pontKmnel = (km: number): [number, number] => {
    const i = kum.findIndex((k) => k >= km);
    return g[i < 0 ? g.length - 1 : i];
  };

  // Szakaszhatárok: a közbenső megállók km-je, sorrendben, majd a cél.
  const allomasok = [...b.kozbenso]
    .filter((k) => k.index > 0 && k.index < g.length - 1)
    .sort((x, y) => x.index - y.index)
    .map((k) => ({ km: kum[k.index], rakodas: Math.max(0, k.rakodasPerc) }));
  allomasok.push({ km: osszKm, rakodas: 0 });

  let t = b.most.getTime();
  let km = 0;
  let vezetett = 0;
  let szunetOta = SZUNET_UTAN_PERC - Math.min(SZUNET_UTAN_PERC, Math.max(0, b.szunetigPerc ?? SZUNET_UTAN_PERC));
  let muszakHasznalt = 0;
  const muszak = b.muszakPerc ?? Infinity;
  const kezdo = Math.max(0, b.kezdoVarakozasPerc ?? 0);
  if (kezdo > 0) {
    if (kezdo >= muszak) return { hazaer: false, vegeIdo: new Date(t), pont: g[0], hianyKm: Math.round(osszKm), osszKm: Math.round(osszKm) };
    t += kezdo * 60000;
    muszakHasznalt += kezdo;
    if (kezdo >= SZUNET_PERC) szunetOta = 0;
  }
  const vege = () => ({ hazaer: false as const, vegeIdo: new Date(t), pont: pontKmnel(km), hianyKm: Math.round(osszKm - km), osszKm: Math.round(osszKm) });

  for (const a of allomasok) {
    let kell = Math.max(0, (a.km - km) * percPerKm);
    for (let kor = 0; kell > 1e-9 && kor < 20; kor++) {
      const keret = Math.min(b.hatraPerc - vezetett, muszak - muszakHasznalt);
      const szunetig = SZUNET_UTAN_PERC - szunetOta;
      const most = Math.min(kell, Math.max(0, keret), Math.max(0, szunetig));
      t += most * 60000;
      km += most / percPerKm;
      kell -= most;
      vezetett += most;
      muszakHasznalt += most;
      szunetOta += most;
      if (kell <= 1e-9) break;
      if (keret <= szunetig) return vege(); // elfogyott a napi vezetés vagy a műszak
      // Kötelező szünet — ha a műszakba még belefér, utána mehet tovább.
      if (muszakHasznalt + SZUNET_PERC >= muszak) return vege();
      t += SZUNET_PERC * 60000;
      muszakHasznalt += SZUNET_PERC;
      szunetOta = 0;
    }
    km = a.km;
    if (a.rakodas > 0) {
      if (muszakHasznalt + a.rakodas > muszak) return vege();
      t += a.rakodas * 60000;
      muszakHasznalt += a.rakodas;
      if (a.rakodas >= SZUNET_PERC) szunetOta = 0;
    }
  }
  return { hazaer: true, erkezes: new Date(t), maradPerc: Math.max(0, Math.round(b.hatraPerc - vezetett)), osszKm: Math.round(osszKm) };
}

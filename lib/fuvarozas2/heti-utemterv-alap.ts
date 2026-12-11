// Hét rács 2.0 · becslő motor (tiszta modul, nincs I/O, nincs Date.now()).
// Spec: docs/het-racs-2-terv.md („Becslő motor”), teszt: scripts/teszt-het-utemterv.ts.
//
// Idők kívül: helyi Budapest "YYYY-MM-DDTHH:MM"; belül valós (UTC) percben számolunk a
// kamionstop.ts DST-biztos helpereivel (valos/helyi), a nap-hozzárendelés a helyi naptári nap.
//
// Vezetési szabály (lib/fuvarozas/eta-lanc.ts vezetSzaballyal + megalloTavozas):
//   - min(maradék, szünetig, keretig, tilalomig) vezetés; ha a tilalom ér előbb (vagy egyszerre):
//     megállás az ablak elején, várakozás a végéig (≥ szünet → folyamatos nullázás, ≥ napi pihenő →
//     mindkét számláló nullázás); különben ha keretig <= szünetig → napi pihenő, egyébként szünet.
//   - megállóban várakozás az ablakTol-ig (≥ 45 p szünet, ≥ 660 p napi pihenő); a rakodás nem szünet.
//   - a fuvar első megállója előtti tétlen rés (előző távozás → indulás) ugyanígy várakozásnak számít.
// Napi mérleg: a vezetés/km a ténylegesen arra a helyi napra eső percek szerint (a szakasz km-je a
// vezetett percekkel arányosan oszlik — napi pihenő, kamionstop és éjfél is vágja). A kezdő napon a
// vezetés tartalmazza a kezdes.napiPerc-et. `vegez` = az aznapi utolsó megálló-távozás, ha utána
// aznap nincs több menet / érkezés / napi pihenő / kamionstop; különben null.
//
// Napzárás (Zoltán, 2026-12-03) — csak ha a paraméterben van `hazaVaros`: a kocsi NEM az utolsó
// lerakásnál végez. Ha másnapra van megbízása, a lerakás után rögtön elindul a következő felrakóhoz
// („előreáll”; a rakodás a tervezett napon kezdődik), és akkor végez, amikor odaért. Ha másnapra
// nincs (vagy hétvége jön, vagy ez volt a lánc utolsó fuvarja), hazamegy a telephelyre (`haza`
// szakasz), és akkor végez, amikor megérkezett; a következő fuvarra onnan áll rá (`raallasOtthonrol`).

import { helyi, napEltol, valos, type TilalmiAblak } from "@/lib/fuvarozas2/kamionstop";
import type { Pont } from "@/lib/fuvarozas2/tervezo-alap";

export type UtemMegallo = {
  tipus: "felrako" | "lerako";
  varos: string;
  nap: string;                 // tervezett nap "YYYY-MM-DD"
  ablakTol: string | null;     // helyi "YYYY-MM-DDTHH:MM"
  ablakIg: string | null;
  rakodasPerc: number;         // tanult vagy alapértelmezett
  /** B1: a megállóban töltött idő állásnak számít (bejegyzés-megálló: szerviz, mosás …), nem rakodás. */
  allasnakSzamit?: boolean;
};
export type UtemFuvar = {
  id: string; cim: string; jelleg: "ber" | "sajat";
  dijFt: number | null;        // forintra váltva; saját: null
  megallok: UtemMegallo[];     // sorrendben, ≥ 1
  /** Menet a megállók között (megallok.length - 1 elem): perc és km. */
  szakaszok: { perc: number; km: number; becsles: boolean }[];
  /** Üres ráállás az előző pontról az első megállóig. */
  raallas: { perc: number; km: number; becsles: boolean };
  /**
   * A „ráállás” valójában rakott menet: a fuvar felrakója (ma-módban) már kész, a lánc onnan
   * indul, és az első hátralévő megálló lerakó. Ekkor a km rakott (rakottKm, ftKm, bér-szétosztás).
   */
  raallasRakott?: boolean;
  /**
   * A kocsi rakottan ÁLL: korábbi napon rakodott (előre rakodás), most nem megy, és a lerakó későbbi napra
   * szól. Ekkor nem indul azonnal — a lerakó napjának reggelén megy (2026-12-05: Gergő pénteken megrakodott
   * a hétfői fuvarra; lejelentés után a becslés „szombat este odaér”-t írt volna).
   */
  rakottanAll?: boolean;
  /** Üres hazaút az utolsó megállótól a telephelyig — ha utána a kocsi hazamegy (lásd „Napzárás”). */
  haza?: { perc: number; km: number; becsles: boolean };
  /** Ráállás a telephelyről az első megállóig — ha a kocsi előtte hazament. */
  raallasOtthonrol?: { perc: number; km: number; becsles: boolean };
  /**
   * Fuvaron belüli hazamenet (2026-12-11, Zoltán): ha egy megálló (jellemzően a lerakó) a megbízás szerint
   * nem másnap, hanem később van (péntek felrakás → hétfő lerakás), a kocsi nem viszi le előbb: a hazaVaros-ra
   * megy, ott végez, és a megálló napjának reggelén indul onnan. Kulcs: a megálló indexe; `oda` az előző
   * pontról (0-s indexnél a kocsi mostani helyéről) a telephelyig, `vissza` a telephelyről a megállóig.
   * A „másnap” előbb lerakás (2026-12-03) marad: az csak egy napnyi eltérésnél él.
   */
  hazaKozben?: Record<number, { oda: { perc: number; km: number; becsles: boolean }; vissza: { perc: number; km: number; becsles: boolean } }>;
};
export type UtemKezdes = {
  ido: string;                 // a lánc legkorábbi kezdése (pl. holnap 06:00, vagy most)
  folyamatosPerc: number;      // utolsó ≥45 p szünet óta vezetett
  napiPerc: number;            // ma már vezetett (tachóból: 540 − napi_hatra)
};
export type UtemParam = {
  napKezdes: string;           // "06:00" — egy új nap legkorábbi indulása, ha nincs ablak
  szunetUtanPerc: number; szunetPerc: number; napiMaxPerc: number; napiPihenoPerc: number; // 270/45/540/660
  tilalmak: TilalmiAblak[];
  /**
   * B1 (docs/het-b1-terv.md): a kocsi foglalt időszakai (hely nélküli vagy egész napos bejegyzés,
   * sofőr-távollét), helyi "YYYY-MM-DDTHH:MM". Közben nem vezet és nem rakodik; a kivárás állásnak számít.
   */
  foglalt?: { tol: string; ig: string }[];
  /** A telephely neve („Szakoly”). Ha meg van adva, él a „Napzárás” szabály (előreállás / hazamenet). */
  hazaVaros?: string;
};

export type MegalloEredmeny = {
  tipus: "felrako" | "lerako"; varos: string;
  /** A megálló megbízás szerinti napja — ha a becsült érkezés korábbi, a kocsi előbb odaér, mint amire a megbízás szól. */
  nap?: string;
  erkezes: string; kezdes: string; tavozas: string; varakozasPerc: number;
  tartalekPerc: number | null; // ablakIg − erkezes (percben); nincs ablakIg → null
  /**
   * Fuvaron belüli hazamenetnél (UtemFuvar.hazaKozben): mikor érne oda még aznap, ha egyenesen menne —
   * csak ha a vezetési idő (napi keret, szünet) belefér. A terv a megbízás napja; ez csak jelzés, hogy
   * érdemes-e telefonálni, átveszik-e előbb (nyitvatartást nem ismerünk). (2026-12-11, Zoltán)
   */
  maOdaerhet?: string;
};
export type FuvarEredmeny = {
  id: string;
  megallok: MegalloEredmeny[];
  rakottKm: number; uresKmElotte: number; dijFt: number | null; ftKm: number | null; // díj / rakott km, egészre
  legszukebbTartalek: number | null; // min(tartalekPerc), ha van
  becsles: boolean;                  // bármely szakasz becslés
};
export type NapMerleg = {
  nap: string;
  /** Mikor és hol végez aznap. `mod`: „haza” = megérkezett a telephelyre; „eloreall” = odaért a másnapi felrakóhoz; nincs = az utolsó megálló-távozás. */
  vegez: { ido: string; varos: string; mod?: "haza" | "eloreall" } | null;
  rakottKm: number; uresKm: number;
  berFt: number;              // több napos fuvar: km-arányosan szétosztva a napokra
  vezetesPerc: number;
  napiPihenoTol: string | null; // ha aznap a lánc napi pihenőre áll meg útközben
  kamionstop: TilalmiAblak | null;
};
export type KocsiUtemterv = { fuvarok: FuvarEredmeny[]; napok: NapMerleg[] };

type NapGyujto = {
  vezetes: number; rakott: number; ures: number; ber: number;
  vegez: { ido: string; varos: string; mod?: "haza" | "eloreall" } | null;
  napiPihenoTol: string | null;
  kamionstop: TilalmiAblak | null;
};

/** Csökkentett napi pihenő (9 óra) — az előreállás éjszakájára. */
const CSOKKENTETT_NAPI_PIHENO_PERC = 540;

const ures = (): NapGyujto => ({ vezetes: 0, rakott: 0, ures: 0, ber: 0, vegez: null, napiPihenoTol: null, kamionstop: null });
const napja = (t: number) => helyi(t).slice(0, 10);
const egesz = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);

export function utemterv(fuvarok: UtemFuvar[], kezdes: UtemKezdes, p: UtemParam, napok: string[]): KocsiUtemterv {
  const gyujto = new Map<string, NapGyujto>();
  const g = (nap: string) => {
    let x = gyujto.get(nap);
    if (!x) gyujto.set(nap, (x = ures()));
    return x;
  };
  const tilalmak = p.tilalmak
    .map((a) => ({ tol: valos(a.tol), ig: valos(a.ig), ablak: a as TilalmiAblak | null }))
    .sort((a, b) => a.tol - b.tol);
  const foglaltak = (p.foglalt ?? [])
    .map((a) => ({ tol: valos(a.tol), ig: valos(a.ig), ablak: null as TilalmiAblak | null }))
    .filter((a) => Number.isFinite(a.tol) && Number.isFinite(a.ig) && a.ig > a.tol)
    .sort((a, b) => a.tol - b.tol);
  /** Menet közbeni megállás-okok: kamionstop (ablak ≠ null) és foglalt időszak (ablak = null). */
  const blokkok = [...tilalmak, ...foglaltak].sort((a, b) => a.tol - b.tol);

  /** Ha `x` foglalt időszakba esik, annak a végéig tol (egymásba érő időszakokon át). */
  const foglaltUtan = (x: number) => {
    let y = x;
    for (let kor = 0; kor < 50; kor++) {
      const f = foglaltak.find((a) => a.tol <= y && y < a.ig);
      if (!f) break;
      y = f.ig;
    }
    return y;
  };
  /** Rakodás kezdete: ne essen foglalt időszakba, és ne is nyúljon bele (különben utána kezd). */
  const rakodasKezd = (x: number, perc: number) => {
    let y = x;
    for (let kor = 0; kor < 50; kor++) {
      y = foglaltUtan(y);
      const bele = foglaltak.find((a) => a.tol > y && a.tol < y + perc);
      if (!bele) break;
      y = bele.ig;
    }
    return y;
  };

  let t = valos(kezdes.ido);
  let folyamatos = Math.max(0, kezdes.folyamatosPerc);
  let napi = Math.max(0, kezdes.napiPerc);
  g(napja(t)).vezetes += napi;

  /** Állás (várakozás) hatása a számlálókra. */
  const allas = (perc: number) => {
    if (perc >= p.szunetPerc) folyamatos = 0;
    if (perc >= p.napiPihenoPerc) napi = 0;
  };

  /** Vezetett darab rögzítése a napokra (éjfélnél vágva, km arányosan). */
  const rogzit = (tol: number, perc: number, km: number, rakott: boolean, fuvarNapKm: Map<string, number>) => {
    let s = tol;
    let hatra = perc;
    while (hatra > 0) {
      const nap = napja(s);
      const ejfel = valos(`${napEltol(nap, 1)}T00:00`);
      const most = Math.min(hatra, ejfel - s);
      const dkm = (km * most) / perc;
      const x = g(nap);
      x.vezetes += most;
      if (rakott) {
        x.rakott += dkm;
        fuvarNapKm.set(nap, (fuvarNapKm.get(nap) ?? 0) + dkm);
      } else x.ures += dkm;
      x.vegez = null;
      s += most;
      hatra -= most;
    }
  };

  /** Menet a vezetési szabállyal és a kamionstoppal; visszaadja az érkezést. */
  const vezet = (percBe: number, km: number, rakott: boolean, fuvarNapKm: Map<string, number>) => {
    const ossz = egesz(percBe);
    if (ossz <= 0) {
      if (km > 0) {
        const x = g(napja(t));
        if (rakott) {
          x.rakott += km;
          fuvarNapKm.set(napja(t), (fuvarNapKm.get(napja(t)) ?? 0) + km);
        } else x.ures += km;
      }
      return;
    }
    let maradek = ossz;
    // Egymást követő megállás-okok (kamionstop, foglalt) kivárása összeadódik (QA2 #2).
    let egymasUtan = 0;
    // Védőkorlát hibás (óriási) menetidőre.
    for (let kor = 0; maradek > 0 && kor < 1000; kor++) {
      const ban = blokkok.find((a) => a.ig > t);
      if (ban && ban.tol <= t) {
        const x = g(napja(t));
        if (ban.ablak) x.kamionstop ??= { ...ban.ablak };
        x.vegez = null;
        egymasUtan += ban.ig - t;
        allas(egymasUtan);
        t = ban.ig;
        continue;
      }
      egymasUtan = 0;
      const tilalomig = ban ? ban.tol - t : Infinity;
      const szunetig = p.szunetUtanPerc > 0 ? Math.max(0, p.szunetUtanPerc - folyamatos) : Infinity;
      const keretig = p.napiMaxPerc > 0 ? Math.max(0, p.napiMaxPerc - napi) : Infinity;
      const most = Math.min(maradek, szunetig, keretig, tilalomig);
      if (most > 0) {
        rogzit(t, most, (km * most) / ossz, rakott, fuvarNapKm);
        t += most;
        maradek -= most;
        folyamatos += most;
        napi += most;
      }
      if (maradek <= 0) break;
      // A tilalom ér előbb (vagy egyszerre): a következő körben az ablak végéig vár — ez fedi a szünetet/pihenőt.
      if (tilalomig <= Math.min(szunetig, keretig)) continue;
      if (keretig <= szunetig) {
        const x = g(napja(t));
        x.napiPihenoTol ??= helyi(t);
        x.vegez = null;
        t += p.napiPihenoPerc;
        folyamatos = 0;
        napi = 0;
      } else {
        // Ha a szünet tilalmi ablakba nyúlik, a következő kör az ablak végéig vár (a várakozás fedi).
        t += p.szunetPerc;
        folyamatos = 0;
      }
    }
  };

  const fuvarEredmenyek: FuvarEredmeny[] = [];
  const berTetelek: { dij: number; napKm: Map<string, number>; tartalekNap: string }[] = [];

  /** Hazamenet a telephelyre: üres menet, és az érkezés napján ott végez. */
  const hazamegy = (h: { perc: number; km: number }) => {
    vezet(h.perc, h.km, false, new Map());
    g(napja(t)).vegez = { ido: helyi(t), varos: p.hazaVaros ?? "", mod: "haza" };
  };
  let otthon = false;

  /**
   * Fuvaron belüli hazamenet (UtemFuvar.hazaKozben): ha a megálló napja későbbi, mint a mostani nap
   * másnapja, rakottan hazamegy, ott végez, és a megálló napjának reggelén onnan indul. Igaz, ha így ment.
   */
  let maOdaerhet: string | null = null;
  const kozbenHaza = (f: UtemFuvar, i: number, m: UtemMegallo, napKm: Map<string, number>): boolean => {
    const h = f.hazaKozben?.[i];
    if (!h || !p.hazaVaros || m.nap <= napEltol(napja(t), 1)) return false;
    // Egyenes út még aznap: csak ha a napi vezetési keret belefér (a 4,5 órás szünettel); kamionstopot nem nézünk.
    const egyenes = i === 0 ? f.raallas.perc : (f.szakaszok[i - 1]?.perc ?? 0);
    const keret = p.napiMaxPerc > 0 ? p.napiMaxPerc - napi : Infinity;
    if (egyenes > 0 && egyenes <= keret) {
      const szunet = p.szunetUtanPerc > 0 && folyamatos + egyenes > p.szunetUtanPerc ? p.szunetPerc : 0;
      const erk = t + egyenes + szunet;
      if (napja(erk) === napja(t)) maOdaerhet = helyi(erk);
    }
    vezet(h.oda.perc, h.oda.km, true, napKm);
    g(napja(t)).vegez = { ido: helyi(t), varos: p.hazaVaros, mod: "haza" };
    const indulas = foglaltUtan(Math.max(t, valos(`${m.nap}T${p.napKezdes}`)));
    allas(indulas - t);
    t = indulas;
    vezet(h.vissza.perc, h.vissza.km, true, napKm);
    return true;
  };

  for (let fi = 0; fi < fuvarok.length; fi++) {
    const f = fuvarok[fi];
    const elozo = fi > 0 ? fuvarok[fi - 1] : null;
    const napKm = new Map<string, number>();
    let raallas = f.raallas;
    const megallok: MegalloEredmeny[] = [];
    let elsoTavozasNap: string | null = null;

    for (let i = 0; i < f.megallok.length; i++) {
      const m = f.megallok[i];
      let eloreAll = false;
      if (i === 0) {
        if (p.hazaVaros && elozo) {
          const tNap = napja(t);
          if (m.nap === napEltol(tNap, 1)) eloreAll = true; // másnap dolgozik: rögtön megközelíti a felrakót
          else if (m.nap > tNap && elozo.haza) { hazamegy(elozo.haza); otthon = true; }
        }
        if (otthon && f.raallasOtthonrol && !f.raallasRakott) raallas = f.raallasOtthonrol;
        otthon = false;
        // Indulás: max(előző távozás, a megálló napjának napKezdes-e); a tétlen rés várakozás. Előreállásnál azonnal.
        // A már felrakott, úton lévő kocsi (a lánc első fuvarja, rakott ráállással) NEM vár a megálló napjáig:
        // ha a lerakó csak másnapra szól, akkor is azt kell látni, mikor ér oda (2026-12-03: Micó 17:24-kor
        // Debrecennél járt, a becslés mégis „holnap 06:24”-et írt, mert reggel 6-tól számolta az utat).
        const uton = fi === 0 && !!f.raallasRakott && !f.rakottanAll;
        if (uton && kozbenHaza(f, i, m, napKm)) {
          // Rakottan úton, de a lerakó csak napok múlva van: hazamegy vele, és a lerakó napján indul.
        } else {
          const indulas = foglaltUtan(eloreAll || uton ? t : Math.max(t, valos(`${m.nap}T${p.napKezdes}`)));
          allas(indulas - t);
          t = indulas;
          vezet(raallas.perc, raallas.km, !!f.raallasRakott, napKm);
        }
      } else if (!kozbenHaza(f, i, m, napKm)) {
        const sz = f.szakaszok[i - 1] ?? { perc: 0, km: 0, becsles: false };
        vezet(sz.perc, sz.km, true, napKm);
      }
      const erkezes = t;
      const ezMaOdaerhet = maOdaerhet;
      maOdaerhet = null;
      g(napja(erkezes)).vegez = null;
      // Előreállás: a kocsi előző nap odaért — aznap ott végez, a rakodás a tervezett napon indul.
      const korabban = eloreAll && napja(erkezes) < m.nap;
      if (korabban) g(napja(erkezes)).vegez = { ido: helyi(erkezes), varos: m.varos, mod: "eloreall" };
      const ablak = m.ablakTol ? valos(m.ablakTol) : null;
      // Az előreállás éjszakája napi pihenő: legalább a csökkentett 9 óra (561/2006/EK), és nullázza a számlálókat.
      const tol = korabban ? Math.max(ablak ?? 0, valos(`${m.nap}T${p.napKezdes}`), erkezes + CSOKKENTETT_NAPI_PIHENO_PERC) : ablak;
      const kezd = rakodasKezd(tol != null && tol > erkezes ? tol : erkezes, egesz(m.rakodasPerc));
      const varakozas = kezd - erkezes;
      allas(varakozas);
      if (korabban) { folyamatos = 0; napi = 0; }
      const tavozas = kezd + egesz(m.rakodasPerc);
      if (m.allasnakSzamit) allas(tavozas - erkezes);
      t = tavozas;
      g(napja(tavozas)).vegez = { ido: helyi(tavozas), varos: m.varos };
      elsoTavozasNap ??= napja(tavozas);
      megallok.push({
        tipus: m.tipus, varos: m.varos, nap: m.nap,
        erkezes: helyi(erkezes), kezdes: helyi(kezd), tavozas: helyi(tavozas),
        varakozasPerc: varakozas,
        tartalekPerc: m.ablakIg ? valos(m.ablakIg) - erkezes : null,
        ...(ezMaOdaerhet ? { maOdaerhet: ezMaOdaerhet } : {}),
      });
    }

    const rakottKm = f.szakaszok.reduce((s, x) => s + x.km, 0) + (f.raallasRakott ? raallas.km : 0);
    const tartalekok = megallok.map((m) => m.tartalekPerc).filter((x): x is number => x != null);
    fuvarEredmenyek.push({
      id: f.id,
      megallok,
      rakottKm,
      uresKmElotte: f.raallasRakott ? 0 : raallas.km,
      dijFt: f.dijFt,
      ftKm: f.dijFt != null && rakottKm > 0 ? Math.round(f.dijFt / rakottKm) : null,
      legszukebbTartalek: tartalekok.length ? Math.min(...tartalekok) : null,
      becsles: raallas.becsles || f.szakaszok.some((x) => x.becsles),
    });
    if (f.jelleg === "ber" && f.dijFt != null) {
      berTetelek.push({ dij: f.dijFt, napKm, tartalekNap: elsoTavozasNap ?? napja(t) });
    }
  }

  // A lánc végén (nincs több megbízás az ablakban) a kocsi hazamegy.
  const utolsoFuvar = fuvarok[fuvarok.length - 1];
  if (p.hazaVaros && utolsoFuvar?.haza) hazamegy(utolsoFuvar.haza);

  // Bér napokra: a rakott km arányában (rakott km nélkül: az első távozás napjára).
  for (const b of berTetelek) {
    const ossz = [...b.napKm.values()].reduce((s, x) => s + x, 0);
    if (ossz > 0) for (const [nap, km] of b.napKm) g(nap).ber += (b.dij * km) / ossz;
    else g(b.tartalekNap).ber += b.dij;
  }

  const napMerlegek: NapMerleg[] = napok.map((nap) => {
    const x = gyujto.get(nap) ?? ures();
    return {
      nap,
      vegez: x.vegez,
      rakottKm: x.rakott,
      uresKm: x.ures,
      berFt: x.ber,
      vezetesPerc: x.vezetes,
      napiPihenoTol: x.napiPihenoTol,
      kamionstop: x.kamionstop,
    };
  });

  return { fuvarok: fuvarEredmenyek, napok: napMerlegek };
}

// --- Betöltő-segédek (tiszta; a heti-utemterv.ts 5. lépése használja, a teszt közvetlenül hívja) ---

export type LancMegalloBe = { tipus: "felrako" | "lerako"; varos: string; cim: string; pont: Pont | null; kesz: boolean };
/** Honnan indul a ráállás: pont (ha ismert) és a hely neve (a koordináta nélküli „azonos hely” döntéshez). */
export type LancHely = { pont: Pont | null; varos: string; cim: string | null };

/**
 * A kocsi láncának kiindulópontjai fuvaronként. Ma-módban a kész fuvarok kimaradnak (csak a
 * kiindulópontot adják, ha még nincs előttük élő fuvar), a kész megállók is kimaradnak; az első
 * élő fuvar a saját utolsó kész megállójából indul. `raallasRakott`: ekkor a fuvar egy felrakója
 * már kész és az első hátralévő megálló lerakó — a ráállás valójában rakott menet.
 */
export function lancKiindulasok<F, M extends LancMegalloBe>(
  fuvarok: { f: F; mind: M[]; keszFuvar: boolean; le: Pont | null; /** A fuvar utolsó / első napja — a „közben hazament” döntéshez. */ leNap?: string; felNap?: string }[],
  kezdo: { pont: Pont; varos: string },
  maMod: boolean,
  /** Ha meg van adva: a kész fuvar után több mint egy nappal induló első élő fuvar innen indul (a kocsi közben hazament — 2026-12-05). */
  telephely?: { pont: Pont; varos: string },
): { f: F; megallok: M[]; honnan: LancHely; raallasRakott: boolean }[] {
  const hely = (m: M): LancHely => ({ pont: m.pont, varos: m.varos, cim: m.cim });
  let hol: LancHely = { pont: kezdo.pont, varos: kezdo.varos, cim: null };
  let vanMarElo = false;
  let keszNap: string | null = null;
  const napKul = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
  const ki: { f: F; megallok: M[]; honnan: LancHely; raallasRakott: boolean }[] = [];
  for (const { f, mind, keszFuvar, le, leNap, felNap } of fuvarok) {
    const hatra = maMod ? mind.filter((m) => !m.kesz) : mind;
    if (maMod && (keszFuvar || hatra.length === 0)) {
      // A már elvégzett fuvar csak a kiindulópontot adja (ha még nincs előtte élő fuvar).
      if (!vanMarElo) {
        const u = [...mind].reverse().find((m) => m.pont);
        const utolso = mind[mind.length - 1];
        if (u) hol = hely(u);
        else if (le) hol = { pont: le, varos: utolso?.varos ?? "", cim: utolso?.cim ?? null };
        keszNap = leNap ?? null;
      }
      continue;
    }
    let raallasRakott = false;
    if (maMod && !vanMarElo) {
      const kezdettKesz = mind.filter((m) => m.kesz && m.pont);
      if (kezdettKesz.length) {
        hol = hely(kezdettKesz[kezdettKesz.length - 1]);
        raallasRakott = hatra[0]?.tipus === "lerako" && mind.some((m) => m.kesz && m.tipus === "felrako");
      } else if (telephely && keszNap && felNap && napKul(keszNap, felNap) > 1) {
        hol = { pont: telephely.pont, varos: telephely.varos, cim: null };
      }
    }
    ki.push({ f, megallok: hatra, honnan: hol, raallasRakott });
    vanMarElo = true;
    const utolso = hatra[hatra.length - 1];
    hol = { pont: [...hatra].reverse().find((m) => m.pont)?.pont ?? null, varos: utolso?.varos ?? "", cim: utolso?.cim ?? null };
  }
  return ki;
}

const normHely = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Koordináta nélkül: azonos hely, ha a cím egyezik. */
export function azonosHely(a: { varos: string; cim: string | null }, b: { varos: string; cim: string | null }): boolean {
  const ac = normHely(a.cim), bc = normHely(b.cim);
  return !!ac && ac === bc;
}

/** Azonos település (eltérő cím): városon belüli ráállás. */
function azonosTelepules(a: { varos: string }, b: { varos: string }): boolean {
  const av = normHely(a.varos), bv = normHely(b.varos);
  return !!av && av !== "?" && av === bv;
}

/** Városon belüli ráállás becsült ideje, ha nincs koordináta (pl. Debrecen BMW → Nyomdász u.). */
export const VAROSON_BELULI_PERC = 20;

/**
 * A ráállás szakasza: két ismert pont között a `szakasz` (HU-GO / becslés); ha valamelyik pont
 * hiányzik, azonos helyen 0, különben az ismeretlen-szakasz tartalék (`ismeretlenPerc`, 0 km, becslés).
 */
export function raallasSzakasz(
  honnan: LancHely,
  elso: { pont: Pont | null; varos: string; cim: string | null },
  szakasz: (a: Pont, b: Pont) => { perc: number; km: number; becsles: boolean },
  ismeretlenPerc: number,
): { perc: number; km: number; becsles: boolean } {
  if (honnan.pont && elso.pont) return szakasz(honnan.pont, elso.pont);
  if (azonosHely(honnan, elso)) return { perc: 0, km: 0, becsles: false };
  if (azonosTelepules(honnan, elso)) return { perc: VAROSON_BELULI_PERC, km: 0, becsles: true };
  return { perc: ismeretlenPerc, km: 0, becsles: true };
}

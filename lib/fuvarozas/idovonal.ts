// Napi jármű-idővonal felépítése valós Ecofleet GPS trip-előzményből.
//
// Az Ecofleet Vehicles/getTrips végpontja a napot már "trip"-ekre bontva adja
// vissza (indulás/érkezés cím+koordináta, táv, időtartam), és minden trip
// után megkapjuk, hogy utána mennyi ideig ("stoppedAfter") állt a jármű a
// következő indulásig. Ez a modul ebből építi fel a megjelenítendő
// idővonalat: VEZETÉS és ÁLLÁS szakaszokra bontva, és — mivel egy telephelyi
// megállás gyakran több apró, néhány száz méteres mozgásra esik szét
// (portai bejelentkezés, belső/külső parkoló, rámpához állás, majd újra
// parkoló) — az egymáshoz közeli (< OSSZEVONAS_KM) apró mozgásokat egyetlen
// összevont állás-szakasszá vonja össze, hogy a valós rakodási/lerakodási
// idő ne aprózódjon szét several kis blokkra.
//
// NEM "use server" fájl — tiszta, szinkron függvények, bárhonnan hívhatók.

import type { EcofleetTrip } from "./ecofleet";
import { parseEcofleetTimestamp } from "./ecofleet";
import type { FuvardijPenznem, FuvarTipus } from "./fuvar-constants";
import type { CimPontossag } from "./varos";
import { budapestNapISO } from "./idozona";
import { erintesDontes, varosKorben, type ErintesDontes } from "./varos-erintes";

/** Két koordináta közti távolság km-ben (haversine). */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Ennél közelebbi (km) apró mozgásokat egy állás-szakaszként kezelünk (porta, parkoló, rámpa). */
const OSSZEVONAS_KM = 1.5;

export type AllasKategoria = "rovid" | "rakodas" | "piheno";

/**
 * Ennél közelebb (km) tekintjük úgy, hogy a jármű egy tervezett fel-/lerakó
 * CÍMNÉL van. Szándékosan nagyobb, mint amilyen pontos egy geokódolt cím:
 * egy telephelyen a kamion a portától a külső parkolón át a rámpáig több
 * száz métert, nagyobb ipari parkban akár egy-két kilométert is mozog
 * (lásd OSSZEVONAS_KM), és a megbízáson szereplő cím is gyakran csak a cég
 * székhelye, nem a konkrét kapu. Ennél szűkebb sugárral a rendszer
 * rendszeresen NEM ismerné fel a ténylegesen megtörtént rakodást.
 */
const CIM_TAVOLSAG_KM = 2;

/**
 * Ha a megbízáson CSAK a település neve szerepel ("Nyírjákó", "Ebes"),
 * a geokódolt pont a falu/város közepe, a tényleges rakodóhely (major,
 * ipartelep, raktár) viszont jellemzően a település szélén van — élesben
 * (2026-09-18) Micó Nyírjákón felrakott, Ebesen az ipartelepen állt két
 * órát, és a 2 km-es kör egyiket sem érte el, a fuvar "nincs érintés"
 * maradt. Ilyen címnél a település kiterjedésének megfelelő, tágabb kört
 * nézünk; a felismerés ettől "bizonytalan" jelölést kap (lásd
 * TervezettMegallo.bizonytalanFelismeres), a felület kérdőjellel mutatja.
 */
const CIM_TAVOLSAG_CSAK_VAROS_KM = 4;

/** Egy tervezett cím felismerési köre (km) a cím pontossága szerint. */
export function cimSugarKm(pontossag: CimPontossag): number {
  return pontossag === "csak_varos" ? CIM_TAVOLSAG_CSAK_VAROS_KM : CIM_TAVOLSAG_KM;
}

/** Egy tervezett fel-/lerakó cím koordinátája és felismerési köre (km, alapértelmezés CIM_TAVOLSAG_KM). */
export type TervezettCim = { lat: number; lon: number; sugarKm?: number };

/** Igaz, ha a pont valamelyik tervezett cím felismerési körén belül van. */
export function tervezettCimKozeleben(lat: number, lon: number, tervezettCimek: TervezettCim[]): boolean {
  return tervezettCimek.some((c) => haversineKm(lat, lon, c.lat, c.lon) < (c.sugarKm ?? CIM_TAVOLSAG_KM));
}

/**
 * Becslés arra, hogy egy állás inkább rövid megállás, rakodás/ügyintézés,
 * vagy (napi/heti) pihenő volt-e. Elsősorban helyalapú: ha az állás a nap
 * tervezett fuvarjainak valamelyik geokódolt fel-/lerakó címének
 * felismerési körén belül van, biztosan rakodás/ügyintézés, függetlenül
 * attól, meddig tartott. Enélkül tisztán időtartam-alapú heurisztika.
 * Tájékoztató jellegű.
 */
function allasKategoria(durationSec: number, lat: number, lon: number, tervezettCimek: TervezettCim[]): AllasKategoria {
  if (tervezettCimKozeleben(lat, lon, tervezettCimek)) return "rakodas";
  if (durationSec >= 6 * 3600) return "piheno";
  if (durationSec >= 15 * 60) return "rakodas";
  return "rovid";
}

export type IdovonalSzakasz =
  | {
      tipus: "indulas";
      idopont: Date;
      cim: string | null;
      lat: number;
      lon: number;
    }
  | {
      tipus: "vezetes";
      kezdet: Date;
      veg: Date;
      tavKm: number;
      idotartamSec: number;
      atlagSebesseg: number;
      honnan: string | null;
      hova: string | null;
      hovaLat: number;
      hovaLon: number;
      /** Igaz, ha ez egy még folyamatban lévő, az Ecofleet által még le nem zárt (ezért csak élő GPS-pozícióból becsült) szakasz. */
      elo?: boolean;
    }
  | {
      tipus: "allas";
      kezdet: Date;
      veg: Date;
      idotartamSec: number;
      cim: string | null;
      lat: number;
      lon: number;
      kategoria: AllasKategoria;
      /** Hány trip-nyi apró mozgás lett összevonva ebbe az egy állás-blokkba. */
      osszevontLepesek: number;
      /** Igaz, ha ez a szakasz az élő GPS-pozíció alapján lett a jelen pillanatig meghosszabbítva (az Ecofleet trip-adata még nem tart eddig). */
      elo?: boolean;
    };

/**
 * Egy jármű egy napi (vagy tetszőleges) trip-listájából felépíti a
 * megjelenítendő idővonal-szakaszokat, időrendben.
 *
 * `tervezettCimek`: a nap tervezett saját fuvarjainak geokódolt fel-/lerakó
 * koordinátái (lásd allasKategoria) — csak a helyalapú állás-kategorizáláshoz
 * kell, a szakaszok felépítését nem befolyásolja.
 */
export function epitsIdovonal(trips: EcofleetTrip[], tervezettCimek: TervezettCim[] = []): IdovonalSzakasz[] {
  const rendezett = [...trips]
    .filter((t) => parseEcofleetTimestamp(t.startTimestamp) && parseEcofleetTimestamp(t.endTimestamp))
    .sort((a, b) => parseEcofleetTimestamp(a.startTimestamp)!.getTime() - parseEcofleetTimestamp(b.startTimestamp)!.getTime());

  if (rendezett.length === 0) return [];

  const szakaszok: IdovonalSzakasz[] = [];
  const elso = rendezett[0];
  szakaszok.push({
    tipus: "indulas",
    idopont: parseEcofleetTimestamp(elso.startTimestamp)!,
    cim: elso.startLocation,
    lat: elso.startLatitude,
    lon: elso.startLongitude,
  });

  let i = 0;
  while (i < rendezett.length) {
    const trip = rendezett[i];
    const kezdet = parseEcofleetTimestamp(trip.startTimestamp)!;
    const veg = parseEcofleetTimestamp(trip.endTimestamp)!;
    szakaszok.push({
      tipus: "vezetes",
      kezdet,
      veg,
      tavKm: trip.distance,
      idotartamSec: trip.duration,
      atlagSebesseg: trip.avgSpeed,
      honnan: trip.startLocation,
      hova: trip.endLocation,
      hovaLat: trip.endLatitude,
      hovaLon: trip.endLongitude,
    });

    // Állás e trip után — és amíg a következő trip(ek) csak apró, helyben
    // maradó mozgások, összevonjuk egyetlen állás-blokká.
    let stopSzek = trip.stoppedAfter;
    const stopKezdet = veg;
    let stopLat = trip.endLatitude;
    let stopLon = trip.endLongitude;
    let stopCim = trip.endLocation;
    let osszevontLepesek = 0;
    let j = i + 1;

    while (
      j < rendezett.length &&
      haversineKm(stopLat, stopLon, rendezett[j].endLatitude, rendezett[j].endLongitude) < OSSZEVONAS_KM &&
      rendezett[j].distance < OSSZEVONAS_KM
    ) {
      stopSzek += rendezett[j].duration + rendezett[j].stoppedAfter;
      stopLat = rendezett[j].endLatitude;
      stopLon = rendezett[j].endLongitude;
      stopCim = rendezett[j].endLocation ?? stopCim;
      osszevontLepesek++;
      j++;
    }

    if (stopSzek > 0) {
      const stopVeg = new Date(stopKezdet.getTime() + stopSzek * 1000);
      szakaszok.push({
        tipus: "allas",
        kezdet: stopKezdet,
        veg: stopVeg,
        idotartamSec: stopSzek,
        cim: stopCim,
        lat: stopLat,
        lon: stopLon,
        kategoria: allasKategoria(stopSzek, stopLat, stopLon, tervezettCimek),
        osszevontLepesek,
      });
    }

    i = j;
  }

  return szakaszok;
}

/** Egy nap teljes vezetési ideje másodpercben. */
export function napiVezetettIdoSec(szakaszok: IdovonalSzakasz[]): number {
  return szakaszok
    .filter((sz): sz is Extract<IdovonalSzakasz, { tipus: "vezetes" }> => sz.tipus === "vezetes")
    .reduce((sum, sz) => sum + sz.idotartamSec, 0);
}

/** Egy nap teljes megtett távja km-ben. */
export function napiTavKm(szakaszok: IdovonalSzakasz[]): number {
  return szakaszok
    .filter((sz): sz is Extract<IdovonalSzakasz, { tipus: "vezetes" }> => sz.tipus === "vezetes")
    .reduce((sum, sz) => sum + sz.tavKm, 0);
}

/**
 * Egy saját fuvar (megbízás) becsült elhelyezése az idővonalon — a valós
 * GPS-adattól függetlenül, a megbízás adataiból (időpont, felrakó/lerakó
 * cím, becsült menetidő + rakodási/lerakodási puffer) számolva. A
 * `lib/fuvarozas/actions.ts`-ben épül fel, mert a menetidő-becsléshez
 * hálózati hívás (geokódolás + útvonaltervezés) kell.
 */
export type TervezettFuvarSzakasz = {
  id: string;
  /** A megbízás DB-beli `tipus` mezője — FIGYELEM: a felület a két értéket történelmi okokból fordítva címkézi ("sajat" → "Bér fuvar", "ber" → "Saját fuvar"), lásd megbizasok.ts. */
  fuvarTipus: FuvarTipus;
  megrendelo: string | null;
  pozicioszam: string | null;
  /** Áru, mennyiség, súly, díj — a GPS lap táblázatának Fuvar oszlopához (a megbízásról, lehet üres). */
  aru: string | null;
  mennyiseg: string | null;
  suly: string | null;
  fuvardij: number | null;
  fuvardijPenznem: FuvardijPenznem;
  /** A sofőr által feltöltött fuvarlevél-fotók száma. */
  fuvarlevelFotoDb: number;
  /** A felrakón / kapuban kért szám, ha más, mint a pozíciószám. */
  referencia: string | null;
  honnan: string | null;
  hova: string;
  /**
   * A felrakó + az összes lerakó állomás, útvonal-sorrendben (előbb a
   * felrakó, utána a lerakó(k) — több-megállós mezőnél állomásonként, lásd
   * bontsMegallokra a varos.ts-ben). A dot-jelölőkhöz és az "elhagyva"
   * (kész) jelöléshez kell (lásd jelolMegallokElhagyottkent).
   */
  megallok: TervezettMegallo[];
  /** Becsült felrakás-kezdés időpontja. */
  kezdet: Date;
  /** Becsült lerakás-befejezés időpontja. */
  veg: Date;
  /** Igaz, ha a megbízáson nem volt megadva időpont, ezért a kezdés csak durva alapértelmezés (reggel 7). */
  idoBizonytalan: boolean;
  /** Igaz, ha a menetidőt nem sikerült kiszámolni (cím hiányzik/nem geokódolható), ezért egy átalány (2 óra) szerepel. */
  utvonalBizonytalan: boolean;
  /**
   * Igaz, ha a megbízás lerakási napja későbbi a felrakásénál (pl. pénteki
   * felrakás, hétfői lerakás) — a rakomány a kocsin marad, ezért a nap
   * többi, aznap le is rakott fuvarja után következik (lásd napVegereSorolt).
   */
  tobbNapos: boolean;
};

/** Egy tervezett fuvar egyetlen fel- vagy lerakó állomása, az idővonalon egy kis ponttal jelölve. */
export type TervezettMegallo = {
  /**
   * A megálló sorszáma a fuvar teljes állomás-sorrendjében (0 = az első
   * felrakó, utána a lerakók) — UGYANAZ az indexelés, amit a sofőr kézi
   * jelölése is használ (fuvar_megallok.sorszam - 1, lásd
   * lib/fuvarozas/sofor.ts). Mindkét oldal a bontsMegallokra(felrako) +
   * bontsMegallokra(lerako) sorrendből származik, ezért a két nyilvántartás
   * (kézi megerősítés és GPS-érintés) ugyanarra a sorra írható.
   */
  index: number;
  tipus: "felrako" | "lerako";
  /** Rövid, csak városnév alapú címke (lásd varosNev a varos.ts-ben). */
  cim: string;
  /** A megálló teljes, nyers címszövege — akkor kell, ha egy fuvaron belül két megálló ugyanabban a városban van, és a puszta városnév nem különbözteti meg őket. */
  nyersCim: string;
  /** Mennyire pontosan azonosítható a cím (lásd cimPontossaga a varos.ts-ben) — ettől függ, mennyire bízhatunk a GPS-alapú felismerésben. */
  pontossag: CimPontossag;
  lat: number | null;
  lon: number | null;
  /**
   * Becsült időpont — kezdetben a statikus formula alapján (a szülő fuvar
   * kezdet/veg mezőjéből), a mai napon, élő pozíció esetén viszont az
   * actions.ts láncba fűzi (előző, még el nem hagyott megállótól az élő
   * pozíción át számolva), hogy a valós haladást tükrözze, ne csak a
   * tervezett menetrendet.
   */
  idopont: Date;
  /** Igaz, ha a valós GPS-nyomvonal szerint a jármű már járt itt, és azóta tovább is ment — lásd jelolMegallokElhagyottkent. */
  elhagyva: boolean;
  /** Igaz, ha a jármű a GPS szerint MOST is itt áll (megérkezett, de még nem indult tovább) — lásd jelolMegallokElhagyottkent. */
  eppenItt: boolean;
  /** A geokódoló által visszaadott cím-alak (a naplóhoz: látszik, hova tette a rendszer a címet), ha ismert. */
  geoCimke?: string | null;
  /**
   * A fuvar Teljesítve-jelölésének ideje, ha a fuvar már le van zárva. Egy
   * lezárt fuvar megállója a LEZÁRÁS UTÁN kezdődött látogatást nem kaphatja
   * meg: élesben (2026-09-18) a tegnapi, 09:25-kor lezárt #134 felrakója
   * (Gyöngyöshalász) vitte el a 11:01-es érkezést a mai #135 azonos című
   * felrakója elől, mert a GPS lap csak a mai nyomvonalat látja, és a
   * tegnapi (valódi) látogatása nem volt benne.
   */
  fuvarLezarva?: Date | null;
  /** Ha a jármű járt itt, a tényleges (GPS szerinti) MEGÉRKEZÉS ideje — ide kerül a pont az idővonalon. */
  tenylegesIdo: Date | null;
  /** Ha a jármű már tovább is ment, a tényleges (GPS szerinti) TOVÁBBINDULÁS ideje. Amíg itt áll, null. */
  tenylegesTavozas: Date | null;
  /**
   * Igaz, ha a felismerés csak valószínűsítés, nem bizonyosság — mert a cím
   * csak városnév szintjén ismert, így a koordináta a városközépre mutat, és
   * a közelben történt megállás nem feltétlenül EZ a rakodás volt.
   */
  bizonytalanFelismeres: boolean;
  /**
   * Igaz, ha az érintés "város szintű egyezés": a cím csak települést ad, és
   * a jármű a cím körén kívül, de a településen állt legalább 20 percet
   * (lásd varos-erintes.ts). Ilyenkor bizonytalanFelismeres is igaz. (2026-10-06)
   */
  varosSzintuEgyezes?: boolean;
  /** A sofőr által jelölt várakozás kezdete/vége ezen a megállón (fuvar_megallok). (2026-10-06) */
  varakozasKezdete?: Date | null;
  varakozasVege?: Date | null;
  /**
   * Ettől a pillanattól számít érkezésnek, ha a jármű a cím közelében állt:
   * a megbízás időablakának kezdete (Duvenbeck: PV/PB), különben a felrakás
   * (felrakónál) vagy a lerakás (lerakónál) napjának kezdete. Az ablak ELŐTT
   * véget ért állás nem ehhez a megállóhoz tartozik — az oda-vissza ingázó
   * kocsinál a második fuvar felrakója az első fuvar lerakója, és enélkül a
   * lerakás egy nappal a tényleges lerakás előtt "késznek" látszott.
   */
  ablakKezdet: Date | null;
  /**
   * Igaz a lerakónál, ha az ablakát csak a lerakás NAPJA adja (a megbízás
   * nem adott lerakási ablakot). Ilyenkor a lerakás a tervezett nap előtt is
   * megtörténhet — Micó EUCARGO-fuvarján (#281) Jászberény és Farmos egy
   * nappal korábban volt meg —, ezért jelolMegallokat az ablakot a fuvar
   * első GPS-felrakásáig előrehozza.
   */
  ablakTagithato?: boolean;
  /**
   * Igaz a SAJÁT fuvar olyan felrakójánál, amelynek ablakát csak a nap adja
   * (nincs megadott felrakási ablak): ilyenkor az ablak ELŐTT KEZDŐDÖTT
   * (éjszakán átnyúló) állás nem felrakás. Élesben a kocsi a szakolyi
   * telephelyen éjszakázott, és a reggeli indulás "felrakta" a délutánra
   * tervezett saját fuvart — az a bérfuvar elé ugrott. (2026-10-10)
   */
  ejszakaiAllasKizarva?: boolean;
  /** Honnan tudjuk, hogy a megálló kész: GPS-felismerés, vagy kézi jelölés (sofőr a mobilon, vagy iroda a GPS lapon / a fuvar Teljesítve gombja). */
  keszForras: "gps" | "kezi" | null;
  /** Kézi jelölésnél a jelölő neve (fuvar_megallok.sofor_kesz_by), ha ismert. (2026-10-06) */
  keszBy: string | null;
  /** Kézi készre jelölés ideje (fuvar_megallok.sofor_kesz_at), ha volt. (2026-10-06) */
  keszAt?: Date | null;
  /** A sofőr "Megérkeztem" koppintásának ideje (fuvar_megallok.sofor_megerkezett_at), ha volt. (2026-10-06) */
  keziErkezes?: Date | null;
};

/** Az élő, álló pozícióból képzett állás menetidő-becslése: légvonal × kerülő-szorzó, átlagsebességgel (lásd kiegesziteloAllapottal). */
const ELO_KERULO_SZORZO = 1.3;
const ELO_ATLAG_KMH = 60;
/** Ennyi percnek kell a becsült érkezés óta eltelnie, hogy az álló élő pozíció állásnak számítson (piros lámpa, sorompó nem). */
const ELO_ALLAS_MIN_PERC = 10;
/** Ennél régebbi élő jelre nem képzünk állást: a kocsi azóta bárhol lehet. */
const ELO_JEL_MAX_PERC = 30;

export type EloPozicio = {
  lat: number;
  lon: number;
  cim: string | null;
  /** Igaz, ha a jármű az utolsó ismert adat szerint jár a motorja vagy mozog. */
  mozog: boolean;
  idobelyeg: Date;
};

/**
 * Egy korábbi élő megfigyelés (az 5 perces figyelő egy köre vagy egy
 * oldalbetöltés): hol volt a kocsi, és mozgott-e. Lásd lib/fuvarozas/
 * elo-elozmeny.ts — ebből tudjuk pontosítani, mikor hagyta el a kocsi a
 * lezárt trip végpontját, és mióta áll a mostani helyén, amíg az Ecofleet
 * a nyitott tripet le nem zárja.
 */
export type EloMegfigyeles = { idobelyeg: Date; lat: number; lon: number; mozog: boolean };

/** Légvonalból becsült menetidő (ms) két pont közt: kerülő-szorzóval, átlagsebességgel. */
function becsultMenetidoMs(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return ((haversineKm(lat1, lon1, lat2, lon2) * ELO_KERULO_SZORZO) / ELO_ATLAG_KMH) * 3600000;
}

/**
 * Az Ecofleet Vehicles/getTrips csak a MÁR LEZÁRULT trip-eket adja vissza —
 * egy éppen folyamatban lévő fuvar (vagy egy még véget nem ért állás) tehát
 * nem jelenik meg benne, amíg be nem fejeződik. Emiatt egy ténylegesen most
 * úton lévő kamion idővonalán üres/hiányzó rész látszódna a nap végéig. Ez a
 * függvény az élő GPS-pozíció (Vehicles/getLastData) alapján egészíti ki a
 * lezárt szakaszokat a jelen pillanatig: ha a jármű mozog (vagy már messze
 * jár az utolsó ismert megállási helytől), egy "élő" vezetés-szakaszt told
 * hozzá; ha áll és közel van, az utolsó állás-szakaszt hosszabbítja meg a
 * jelenig.
 *
 * A HIÁNYZÓ ÁLLÁSOK pótlása (élesben 2026-09-18, Micó): az Ecofleet az
 * utolsó lezárt trip "stoppedAfter" mezőjét a következő trip lezárásáig
 * nem tölti ki, ezért a lezárt trip végpontján (P) töltött állás nem
 * látszik; közben a kocsi már a következő helyen (Q) áll, vagy úton van.
 * Egy lezárt trip vége bizonyítottan állás volt P-n, ezért:
 *   - ha a kocsi MOZOG: P-re állás kerül a lezárástól a P elhagyásáig (a
 *     megfigyelésekből, különben a mostani helyig becsült menetidővel
 *     visszaszámolva), utána élő vezetés;
 *   - ha a kocsi Q-n ÁLL, messze P-től: P-re állás a lezárástól a P
 *     elhagyásáig, élő vezetés, majd Q-n élő állás a Q-ra érkezéstől (a
 *     megfigyelésekből: mióta látjuk ott folyamatosan). Megfigyelés nélkül
 *     az egész ismeretlen idő P-é (a lezárt trip a bizonyíték), Q-n az
 *     állás csak a következő megfigyelésekkel nő — a mostani hely nem
 *     kaphatja meg a P-n töltött rakodás idejét (Micó Szakolyba hazaérve a
 *     nyírjákói felrakó "nincs érintés" lett).
 *   - ha az utolsó lezárt szakasz állás volt (a P elhagyása ismert), és a
 *     kocsi Q-n áll: Q-n élő állás a becsült (vagy megfigyelt) érkezéstől.
 * Az élő állás csak akkor jön létre, ha legalább ELO_ALLAS_MIN_PERC-nyi
 * (piros lámpa, sorompó nem), és a jel friss (ELO_JEL_MAX_PERC).
 *
 * `tervezettCimek`: lásd epitsIdovonal — ugyanaz a lista, a most meghosszabbított/újonnan létrehozott élő állás-szakasz kategorizálásához.
 * `elozmeny`: a kocsi korábbi élő megfigyelései, időrendben (lehet üres).
 */
export function kiegesziteloAllapottal(
  lezartSzakaszok: IdovonalSzakasz[],
  elo: EloPozicio | null,
  most: Date,
  tervezettCimek: TervezettCim[] = [],
  elozmeny: EloMegfigyeles[] = []
): IdovonalSzakasz[] {
  let szakaszok = lezartSzakaszok;
  if (!elo || szakaszok.length === 0) return szakaszok;

  const utolso = szakaszok[szakaszok.length - 1];
  const utolsoVeg = utolso.tipus === "indulas" ? utolso.idopont : utolso.veg;

  // Ha az élő pozíció adata régebbi, mint az utolsó lezárt szakasz vége, nincs mit kiegészíteni.
  if (elo.idobelyeg.getTime() <= utolsoVeg.getTime()) return szakaszok;

  const utolsoHely =
    utolso.tipus === "vezetes"
      ? { lat: utolso.hovaLat, lon: utolso.hovaLon, cim: utolso.hova }
      : { lat: utolso.lat, lon: utolso.lon, cim: utolso.cim };

  const tavolsagKm = haversineKm(utolsoHely.lat, utolsoHely.lon, elo.lat, elo.lon);
  const folyamatbanVezet = elo.mozog || tavolsagKm >= OSSZEVONAS_KM;

  const allas = (kezdet: Date, veg: Date, hely: { lat: number; lon: number; cim: string | null }): IdovonalSzakasz => {
    const idotartamSec = Math.max(0, (veg.getTime() - kezdet.getTime()) / 1000);
    return {
      tipus: "allas",
      kezdet,
      veg,
      idotartamSec,
      cim: hely.cim,
      lat: hely.lat,
      lon: hely.lon,
      kategoria: allasKategoria(idotartamSec, hely.lat, hely.lon, tervezettCimek),
      osszevontLepesek: 0,
      elo: true,
    };
  };
  const vezetes = (kezdet: Date, veg: Date): IdovonalSzakasz => ({
    tipus: "vezetes",
    kezdet,
    veg,
    tavKm: tavolsagKm,
    idotartamSec: Math.max(0, (veg.getTime() - kezdet.getTime()) / 1000),
    atlagSebesseg: 0,
    honnan: utolsoHely.cim,
    hova: elo.cim,
    hovaLat: elo.lat,
    hovaLon: elo.lon,
    elo: true,
  });

  if (folyamatbanVezet) {
    const jelFriss = (most.getTime() - elo.idobelyeg.getTime()) / 60000 <= ELO_JEL_MAX_PERC;
    const menetidoMs = becsultMenetidoMs(utolsoHely.lat, utolsoHely.lon, elo.lat, elo.lon);
    const megfigyelesek = elozmeny
      .filter((m) => m.idobelyeg.getTime() > utolsoVeg.getTime() && m.idobelyeg.getTime() <= most.getTime())
      .sort((a, b) => a.idobelyeg.getTime() - b.idobelyeg.getTime());

    // Mióta áll a kocsi a mostani helyen (Q)? A legkorábbi álló
    // megfigyelés, amelytől kezdve mindegyik Q közelében látta. A Q-n belüli
    // araszolás (átállás a rámpához) nem szakítja meg az ott-létet, csak nem
    // is kezdi — Micó 09-30-án Kunhegyesen 10:22-kor állt, 10:23-kor 6 km/h-val
    // araszolt, 10:26-kor megint állt, és a lerakó „nincs érintés” maradt.
    let qOta: Date | null = null;
    for (let i = megfigyelesek.length - 1; i >= 0; i--) {
      const m = megfigyelesek[i];
      if (haversineKm(elo.lat, elo.lon, m.lat, m.lon) >= OSSZEVONAS_KM) break;
      if (!m.mozog) qOta = m.idobelyeg;
    }

    // Mikor hagyta el a kocsi P-t (az utolsó lezárt szakasz helyét)?
    // Legkorábban akkor, amikor utoljára P-n állva láttuk; legkésőbb annyival
    // egy P-től távoli megfigyelés (vagy a Q-ra érkezés, vagy a jelen) előtt,
    // amennyi az odavezető becsült menetidő. A kettő közül a szűkebb dönt.
    const utoljaraPn = megfigyelesek.filter((m) => !m.mozog && haversineKm(utolsoHely.lat, utolsoHely.lon, m.lat, m.lon) < OSSZEVONAS_KM).pop();
    const felsoKorlatok = [
      most.getTime() - menetidoMs,
      ...(qOta ? [qOta.getTime() - menetidoMs] : []),
      ...megfigyelesek
        .filter((m) => m.mozog || haversineKm(utolsoHely.lat, utolsoHely.lon, m.lat, m.lon) >= OSSZEVONAS_KM)
        .map((m) => m.idobelyeg.getTime() - becsultMenetidoMs(utolsoHely.lat, utolsoHely.lon, m.lat, m.lon)),
    ];
    const pElhagyasa = new Date(Math.max(utolsoVeg.getTime(), utoljaraPn?.idobelyeg.getTime() ?? 0, Math.min(...felsoKorlatok)));

    // Az utolsó lezárt szakasz vezetés volt: P-n bizonyítottan állt a kocsi
    // (a trip lezárult), csak az állás hossza hiányzik — pótoljuk.
    const pAllas = utolso.tipus === "vezetes" && jelFriss && pElhagyasa.getTime() - utolsoVeg.getTime() >= ELO_ALLAS_MIN_PERC * 60000 ? allas(utolsoVeg, pElhagyasa, utolsoHely) : null;
    // Az utolsó lezárt szakasz állás volt, de a kocsit UTÁNA is P-n állva
    // láttuk (a telepen belüli átállás tripje még nyitott, az azt követő
    // állás hiányzik): az állást a megfigyelt elhagyásig hosszabbítjuk —
    // Gergő 15:15-kor indult Gyöngyöshalászról, a lezárt állás 13:40-ig tartott.
    const lezartAllasHosszabbitva =
      utolso.tipus === "allas" && jelFriss && utoljaraPn && pElhagyasa.getTime() > utolsoVeg.getTime()
        ? [...szakaszok.slice(0, -1), { ...utolso, veg: pElhagyasa, idotartamSec: (pElhagyasa.getTime() - utolso.kezdet.getTime()) / 1000, elo: true }]
        : null;
    if (lezartAllasHosszabbitva) szakaszok = lezartAllasHosszabbitva;
    const vezetesKezdet = pAllas || lezartAllasHosszabbitva ? pElhagyasa : utolsoVeg;

    if (!elo.mozog && jelFriss) {
      // Q-ra érkezés: megfigyelésből (mióta látjuk ott), különben a P
      // elhagyásától becsült menetidővel — de ha P-n pótolt állás van, a
      // Q-n töltött idő csak a megfigyelésekből számít (lásd fent).
      //
      // A P elhagyásából számolt menetidő csak ALSÓ korlát (P-t legkorábban
      // ekkor hagyta el) — ha egy megfigyelés UTÁNA is úton látta a kocsit,
      // az érkezés legkorábban az onnan számolt menetidő. Micó 09-29-én
      // 07:39-kor „indult” Galgamácsáról (a trip órákig nem zárult le), a
      // korlát 09:50 lett, holott 11:46-kor még 1,5 km-re úton volt, és
      // 11:54-kor állt Etén — az „ott 09:50 óta” két órával több várakozást
      // mutatott (és így került a GPS-naplóba). Megfigyelés nélkül marad a
      // korlát (a Nyírjákó-eset, lásd scripts/teszt-erintes.mts 3c).
      const becsultErkezes = new Date(vezetesKezdet.getTime() + menetidoMs);
      const utolsoUton = megfigyelesek
        .filter(
          (m) =>
            (!qOta || m.idobelyeg.getTime() < qOta.getTime()) &&
            (m.mozog || haversineKm(elo.lat, elo.lon, m.lat, m.lon) >= OSSZEVONAS_KM)
        )
        .pop();
      const alsoKorlat = new Date(
        Math.max(
          becsultErkezes.getTime(),
          utolsoUton ? utolsoUton.idobelyeg.getTime() + becsultMenetidoMs(utolsoUton.lat, utolsoUton.lon, elo.lat, elo.lon) : 0
        )
      );
      const qKezdet = qOta ?? (pAllas ? null : alsoKorlat);
      const qErkezes = qKezdet ? new Date(Math.max(vezetesKezdet.getTime(), Math.min(qKezdet.getTime(), alsoKorlat.getTime()))) : null;
      if (qErkezes && most.getTime() - qErkezes.getTime() >= ELO_ALLAS_MIN_PERC * 60000) {
        return [...szakaszok, ...(pAllas ? [pAllas] : []), vezetes(vezetesKezdet, qErkezes), allas(qErkezes, most, elo)];
      }
    }
    return [...szakaszok, ...(pAllas ? [pAllas] : []), vezetes(vezetesKezdet, most)];
  }

  if (utolso.tipus === "allas") {
    const kiegeszitett = [...szakaszok];
    kiegeszitett[kiegeszitett.length - 1] = {
      ...utolso,
      veg: most,
      idotartamSec: Math.max(0, (most.getTime() - utolso.kezdet.getTime()) / 1000),
      elo: true,
    };
    return kiegeszitett;
  }

  // Az utolsó lezárt szakasz vezetés volt, a jármű azóta (még le nem zárt
  // trip formájában) megállt a végpontján — ezt egy új, élő állás-szakasszal jelezzük.
  return [...szakaszok, allas(utolsoVeg, most, utolsoHely)];
}

/** Szabad szöveges időpont-mezőből ("06:00", "de. 6", stb.) kiolvasott óra:perc, ha felismerhető. */
export function parseIdopontSzoveg(text: string | null): { ora: number; perc: number } | null {
  if (!text) return null;
  const m = text.match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const ora = Number(m[1]);
  const perc = Number(m[2]);
  if (ora > 23 || perc > 59) return null;
  return { ora, perc };
}

/**
 * A valós (GPS-alapú) idővonal-szakaszokból egy időrendi ponthalmazt épít —
 * minden szakasz egyetlen reprezentatív hely+idő párral: indulásnál a
 * kezdőpont, vezetésnél az ÉRKEZÉS helye/ideje, álláson az ONNAN VALÓ
 * TOVÁBBINDULÁS ideje. Ez adja az alapot annak eldöntéséhez, hogy egy
 * tervezett fel-/lerakó pontot a jármű ténylegesen érintett-e, és mikor
 * ment tovább onnan — lásd jelolMegallokElhagyottkent.
 */
export function idovonalPontjai(szakaszok: IdovonalSzakasz[]): { lat: number; lon: number; at: number }[] {
  return szakaszok.map((sz) => {
    if (sz.tipus === "indulas") return { lat: sz.lat, lon: sz.lon, at: sz.idopont.getTime() };
    if (sz.tipus === "vezetes") return { lat: sz.hovaLat, lon: sz.hovaLon, at: sz.veg.getTime() };
    return { lat: sz.lat, lon: sz.lon, at: sz.veg.getTime() };
  });
}

/**
 * Ennyit (km) kell a járműnek egy érintett cím UTÁN ténylegesen távolodnia
 * ahhoz, hogy a megállót elhagyottnak (késznek) vegyük.
 *
 * Ez a küszöb önmagában egy valódi hibát javít: korábban elég volt, hogy a
 * cím közeli érintése után legyen BÁRMILYEN későbbi nyomvonal-pont. Egy
 * telephelyen viszont a rakodás közben is folyamatosan keletkeznek ilyenek
 * (portáról a parkolóba, parkolóból a rámpához) — a rendszer tehát már a
 * rakodás kezdetén késznek jelölte a megállót, holott a kamion még ott állt.
 * Azt akarjuk látni, hogy a jármű valóban elindult a következő cél felé,
 * nem azt, hogy a telepen belül arrébb gurult.
 */
const TOVABBHALADAS_TAVOLSAG_KM = 3;

// Az érintés minimális időtartama és a közvetlen közelség küszöbe a
// varos-erintes.ts-be költözött (erintesDontes), a város szintű egyezéssel együtt. (2026-10-06)

/** A párosításnál ekkora (km) sávokban hasonlítjuk a távolságot — ezen belül nem a méterek, hanem a fuvarok sorrendje dönt (lásd jelolMegallokat). */
const TAV_SAV_KM = 0.5;

/**
 * Megjelöli a jármű EGÉSZ NAPJÁRA, mely tervezett fel-/lerakó pontokat
 * érintette már, és melyeket hagyta el. Három lépés:
 *
 * 1. ÉRINTÉS — a valós GPS-idővonal ÁLLÁS-szakaszai közül keressük a
 *    legutolsót, ami a cím felismerési körén (cimSugarKm) belül van, és elég sokáig
 *    tartott (vagy a helye alapján eleve rakodásnak minősült). Kifejezetten
 *    csak állásokat nézünk: aki csak elhajtott a cím mellett, az nem volt ott.
 *
 * 2. PÁROSÍTÁS — a lehetséges érintéseket a legközelebbi párral kezdve,
 *    kölcsönösen egyszer osztjuk ki, a nap összes megbízására együtt.
 *
 * 3. TOVÁBBHALADÁS — az érintés után volt-e a jármű TOVABBHALADAS_TAVOLSAG_KM-nél
 *    messzebb. Ha igen, a megálló "elhagyva" (kész). Ha nem, a jármű még ott
 *    van: `eppenItt`.
 *
 * Mindkét esetben `tenylegesIdo` az érintés KEZDETE, vagyis a tényleges
 * megérkezés ideje — ezt mutatja az idővonal a becsült időpont helyett.
 */
/**
 * Egy tervezett megálló egy LÁTOGATÁSA: egy vagy több, egymást követő
 * állás-szakasz a cím felismerési körében (cimSugarKm), amik közt a jármű nem
 * távolodott TOVABBHALADAS_TAVOLSAG_KM-nél messzebb. Egy nagy telephelyen
 * (élesben a debreceni BMW-gyár) a kamion a portától a rámpáig, majd a
 * parkolóba másfél-két km-t is gurul, amiből az Ecofleet KÜLÖN trip-eket és
 * külön állásokat csinál — ez egyetlen ottlét, nem két érkezés. Két
 * külön állást két látogatásnak véve a második állás egy MÁSIK, azonos
 * lerakójú fuvart is "igazolt" (élesben: #130 a #126 mellett), miközben a
 * kocsi már máshol állt.
 */
type Latogatas = {
  /** A látogatást alkotó állás-szakaszok indexei az `allasok` listában, időrendben. */
  aik: number[];
  kezdet: Date;
  veg: Date;
  idotartamSec: number;
  /** A legkisebb távolság (km) a címtől a látogatás állásai közül. */
  tav: number;
  /**
   * "cim": a cím felismerési körén belül; "varos": csak város szintű címnél,
   * a településen belül, a körön kívül (lásd varos-erintes.ts). (2026-10-06)
   */
  szint: "cim" | "varos";
  /** Az első állás helye és Ecofleet-címe — a város szintű látogatás ehhez képest "megy tovább". */
  lat: number;
  lon: number;
  allasCim: string | null;
};

function latogatasok(
  m: TervezettMegallo,
  allasok: Extract<IdovonalSzakasz, { tipus: "allas" }>[],
  pontok: { lat: number; lon: number; at: number }[]
): Latogatas[] {
  const sugar = cimSugarKm(m.pontossag);
  // A két szint KÜLÖN gyűlik: a cím körében a régi szabály változatlan (a
  // körön kívüli állás nem szakítja meg a látogatást), a város szintű
  // jelöltek pedig a saját, körön kívüli állásaikból állnak össze.
  const gyujt = (szint: Latogatas["szint"]): Latogatas[] => {
    const eredmeny: Latogatas[] = [];
    let aktualis: Latogatas | null = null;
    allasok.forEach((a, ai) => {
      const tav = haversineKm(m.lat as number, m.lon as number, a.lat, a.lon);
      const ezASzint =
        szint === "cim" ? tav < sugar : tav >= sugar && varosKorben({ pontossag: m.pontossag, varos: m.cim }, tav, a.cim);
      if (!ezASzint) return;
      if (aktualis) {
        const elozoVeg = aktualis.veg.getTime();
        // A cím körében a címtől, város szinten a látogatás első állásától mérjük a továbbhaladást.
        const ref = szint === "cim" ? { lat: m.lat as number, lon: m.lon as number } : { lat: aktualis.lat, lon: aktualis.lon };
        const elment = pontok.some(
          (p) =>
            p.at > elozoVeg &&
            p.at < a.kezdet.getTime() &&
            haversineKm(ref.lat, ref.lon, p.lat, p.lon) >= TOVABBHALADAS_TAVOLSAG_KM
        );
        if (!elment) {
          aktualis.aik.push(ai);
          aktualis.veg = a.veg;
          aktualis.idotartamSec += a.idotartamSec;
          aktualis.tav = Math.min(aktualis.tav, tav);
          return;
        }
        eredmeny.push(aktualis);
      }
      aktualis = { aik: [ai], kezdet: a.kezdet, veg: a.veg, idotartamSec: a.idotartamSec, tav, szint, lat: a.lat, lon: a.lon, allasCim: a.cim };
    });
    if (aktualis) eredmeny.push(aktualis);
    return eredmeny;
  };
  return m.pontossag === "csak_varos" ? [...gyujt("cim"), ...gyujt("varos")] : gyujt("cim");
}

function latogatasDontes(m: TervezettMegallo, l: Latogatas): ErintesDontes {
  return erintesDontes(
    { pontossag: m.pontossag, varos: m.cim, sugarKm: cimSugarKm(m.pontossag), ablakKezdet: m.ablakKezdet, fuvarLezarva: m.fuvarLezarva ?? null, ejszakaiAllasKizarva: m.ejszakaiAllasKizarva },
    { tavKm: l.tav, idotartamSec: l.idotartamSec, kezdet: l.kezdet, veg: l.veg, allasCim: l.allasCim }
  );
}

/**
 * Diagnosztika egy NEM érintett megállóhoz: a jelölt látogatásai (a cím
 * körében vagy város szinten a településen) és a döntés róluk — ha
 * elfogadott, akkor egy másik megálló vitte el a párosításban. A figyelő
 * naplója írja ki (teljesites-figyeles.ts), hogy a "miért nincs érintés"
 * kérdésre a naplóból lehessen válaszolni. (2026-10-06)
 */
export function megalloJeloltjei(
  m: TervezettMegallo,
  szakaszok: IdovonalSzakasz[]
): { kezdet: Date; veg: Date; tavKm: number; idotartamSec: number; szint: "cim" | "varos"; dontes: ErintesDontes }[] {
  if (m.lat == null || m.lon == null || m.pontossag === "ismeretlen") return [];
  const allasok = szakaszok.filter((sz): sz is Extract<IdovonalSzakasz, { tipus: "allas" }> => sz.tipus === "allas");
  return latogatasok(m, allasok, idovonalPontjai(szakaszok)).map((l) => ({
    kezdet: l.kezdet,
    veg: l.veg,
    tavKm: l.tav,
    idotartamSec: l.idotartamSec,
    szint: l.szint,
    dontes: latogatasDontes(m, l),
  }));
}

export function jelolMegallokat(
  fuvarokMegalloi: TervezettMegallo[][],
  szakaszok: IdovonalSzakasz[],
  /** Fuvaronként: a felrakó már korábban igazolva (tárolt GPS-érkezés vagy kézi „Felrakva”) — ld. felrakoNelkulLerakhat. */
  felrakoIgazolva: boolean[] = []
): TervezettMegallo[][] {
  const allasok = szakaszok.filter((sz): sz is Extract<IdovonalSzakasz, { tipus: "allas" }> => sz.tipus === "allas");
  const pontok = idovonalPontjai(szakaszok);
  const elso = parositMegallokat(fuvarokMegalloi, allasok, pontok, felrakoIgazolva);

  // A csak napra szóló lerakó-ablak előrehozása a fuvar első GPS-felrakásáig
  // (lásd TervezettMegallo.ablakTagithato): a korábban lerakott megálló így
  // is kész lesz, de a rakodás ELŐTTI ottlét továbbra sem számít — az ingázó
  // kocsi előző napi állása a lerakónál (a #128 esete) kívül marad.
  let tagitva = false;
  const tagitott = fuvarokMegalloi.map((megallok, fi) => {
    const felrakasok = elso[fi]
      .filter((m) => m.tipus === "felrako" && m.tenylegesIdo)
      .map((m) => m.tenylegesIdo!.getTime());
    if (felrakasok.length === 0) return megallok;
    const rakodas = Math.min(...felrakasok);
    return megallok.map((m) => {
      if (!m.ablakTagithato || !m.ablakKezdet || rakodas >= m.ablakKezdet.getTime()) return m;
      tagitva = true;
      return { ...m, ablakKezdet: new Date(rakodas) };
    });
  });
  return tagitva ? parositMegallokat(tagitott, allasok, pontok, felrakoIgazolva) : elso;
}

/**
 * A lerakó látogatása a fuvar felrakása után van-e. `felrakas.elso` a fuvar
 * felrakójának LEGKORÁBBI elfogadható látogatása (nem feltétlenül az, amelyik
 * végül párosult): a lerakó-látogatásnak legyen olyan állása, amely annál
 * később van (az állások időrendben indexeltek) — a hajnali telephelyi
 * parkolás így nem igazolhatja a délután felrakott fuvar lerakóját, de a
 * pár száz méterre lévő felrakó→lerakó (egy látogatásba olvadó két állás)
 * igen. Ha a felrakónak nincs elfogadható látogatása, a lerakás legalább a
 * felrakási ablak kezdeténél ne kezdődjön korábban.
 */
export function lerakasFelrakasUtan(
  lerakas: { kezdet: Date; aik: number[] },
  felrakas: { elso: { aik: number[] } | null; ablak: number | null }
): boolean {
  if (felrakas.elso && felrakas.elso.aik.length > 0 && lerakas.aik.length > 0) {
    return Math.max(...lerakas.aik) > Math.min(...felrakas.elso.aik);
  }
  if (felrakas.ablak !== null) return lerakas.kezdet.getTime() >= felrakas.ablak;
  return true;
}

/**
 * Teljesülhet-e a lerakó GPS szerint úgy, hogy a nyomvonalban nincs a fuvar
 * felrakójának elfogadható látogatása. Csak akkor, ha a felrakót a GPS nem
 * tudja megítélni (nincs felrakó, vagy egyik sem geokódolható), vagy a
 * felrakás már korábban igazolva van (tárolt GPS-érkezés, kézi „Felrakva”,
 * előre rakodás). Élesben (2026-12-11, AOPU-427) enélkül a még fel sem
 * rakott #478 Balkány-lerakója vitte el a #483 balkányi érkezését: a kocsi
 * ugyanarra a címre vitte a #483-at, és a #478 „ott 08:49 óta” lett.
 */
export function felrakoNelkulLerakhat(
  megallok: TervezettMegallo[],
  felrakoIgazolva: boolean,
  kezdoPont: { lat: number; lon: number } | null = null
): boolean {
  // A lezárt (Teljesítve) fuvar felrakása megtörtént — a lezárás előtti lerakó-látogatását megkaphatja.
  if (felrakoIgazolva || megallok.some((m) => m.fuvarLezarva)) return true;
  const felrakok = megallok.filter((m) => m.tipus === "felrako" && m.lat != null && m.lon != null && m.pontossag !== "ismeretlen");
  if (felrakok.length === 0) return true;
  // A nyomvonal a felrakóról indul (ott állt / rakodott az ablak előtt):
  // a felrakás a trip-előzmény előtt történt, ez is igazolás.
  return !!kezdoPont && felrakok.some((m) => haversineKm(kezdoPont.lat, kezdoPont.lon, m.lat as number, m.lon as number) <= cimSugarKm(m.pontossag));
}

function parositMegallokat(
  fuvarokMegalloi: TervezettMegallo[][],
  allasok: Extract<IdovonalSzakasz, { tipus: "allas" }>[],
  pontok: { lat: number; lon: number; at: number }[],
  felrakoIgazolva: boolean[] = []
): TervezettMegallo[][] {
  // A nap ÖSSZES tervezett megállója egy listában, hogy a párosítás a jármű
  // egész napjára érvényes legyen, ne fuvaronként külön. Enélkül ugyanaz a
  // valós megállás több, egymástól független megbízás megállóját is
  // igazolhatta — a felületen ez úgy látszott, hogy három különböző cím
  // ugyanabban a másodpercben lett kész.
  const lapos = fuvarokMegalloi.flatMap((megallok, fi) => megallok.map((m, mi) => ({ fi, mi, m })));

  const parok: { fi: number; mi: number; latogatas: Latogatas; tav: number }[] = [];
  // A fuvar felrakójának legkorábbi elfogadható látogatása a lerakó-sorrend
  // ellenőrzéséhez (lerakasFelrakasUtan) — az éjszakai-állás szabály nélkül:
  // az átnyúló reggeli rakodás nem PÁROSUL felrakásként, de a lerakás attól
  // még utána jöhet.
  const legkorabbiFelrakas = new Map<number, Latogatas>();
  lapos.forEach(({ fi, mi, m }) => {
    // Felismerhetetlen címnél nincs mihez hasonlítani — ilyet nem jelölünk késznek.
    if (m.lat == null || m.lon == null || m.pontossag === "ismeretlen") return;
    for (const l of latogatasok(m, allasok, pontok)) {
      if (m.tipus === "felrako" && latogatasDontes({ ...m, ejszakaiAllasKizarva: false }, l).elfogadva) {
        const eddigi = legkorabbiFelrakas.get(fi);
        if (!eddigi || Math.min(...l.aik) < Math.min(...eddigi.aik)) legkorabbiFelrakas.set(fi, l);
      }
      // Az időablak előtt véget ért, a fuvar lezárása után kezdődött, a túl
      // rövid és (város szinten) a településen kívüli látogatás nem ehhez a
      // megállóhoz tartozik — a szabályok a varos-erintes.ts erintesDontes-ében.
      if (!latogatasDontes(m, l).elfogadva) continue;
      parok.push({ fi, mi, latogatas: l, tav: l.tav });
    }
  });

  // Párosítás KÖLCSÖNÖSEN egyszer: egy tervezett megállót egyetlen látogatás
  // igazol, és egy látogatás (annak bármely állása) szerepenként egyetlen
  // megállót — egy LERAKÓT és egy FELRAKÓT igen (a kamion ugyanott lerak,
  // majd a következő fuvarhoz felrak: élesben a debreceni BMW-nél a #126
  // lerakása és a #128 felrakása egy ottlét volt), két lerakót vagy két
  // felrakót nem.
  //
  // A távolság csak TAV_SAV_KM-es sávokban számít: ugyanannak a telephelynek
  // két írásmódja pár tíz méterrel eltérő koordinátára geokódolódik, és a
  // méterekkel "közelebbi" pont nem a valós különbség. Egy sávon belül a
  // fuvarok sorrendje (a korábban rögzített/tervezett fuvar), azon belül a
  // megálló, majd a látogatás sorrendje dönt. Élesben enélkül a #130
  // debreceni lerakója vitte el a hajnali BMW-megállást a #126 elől, és a
  // kocsi Pápán állva "lezárta" a debreceni lerakást.
  parok.sort(
    (x, y) =>
      Math.round(x.tav / TAV_SAV_KM) - Math.round(y.tav / TAV_SAV_KM) ||
      x.fi - y.fi ||
      x.mi - y.mi ||
      x.latogatas.aik[0] - y.latogatas.aik[0]
  );
  const foglaltMegallo = new Set<string>();
  const foglaltAllas = new Set<string>();
  const parositas = new Map<string, Latogatas>();
  const lefoglal = (p: (typeof parok)[number]) => {
    const kulcs = `${p.fi}:${p.mi}`;
    const szerep = fuvarokMegalloi[p.fi][p.mi].tipus;
    if (foglaltMegallo.has(kulcs) || p.latogatas.aik.some((ai) => foglaltAllas.has(`${ai}:${szerep}`))) return;
    foglaltMegallo.add(kulcs);
    for (const ai of p.latogatas.aik) foglaltAllas.add(`${ai}:${szerep}`);
    parositas.set(kulcs, p.latogatas);
  };

  // Két menetben: előbb a felrakók, aztán a lerakók. A foglalás szerepenként
  // külön van, ezért a felrakók párosítása ugyanaz, mint eddig; a lerakó
  // viszont csak a SAJÁT fuvarja felrakása UTÁN kezdődött, attól külön
  // látogatással teljesülhet. Élesben (2026-10-10) enélkül a bérfuvar
  // debreceni lerakása "felrakta" az utána következő saját fuvart
  // (Debrecen→Szakoly), a lerakóját pedig a hajnali szakolyi parkolás
  // igazolta — a figyelő a bérfuvarral együtt a saját fuvart is lezárta.
  for (const p of parok) if (fuvarokMegalloi[p.fi][p.mi].tipus === "felrako") lefoglal(p);

  const felrakasFuvaronkent = fuvarokMegalloi.map((megallok, fi) => {
    let ablak: number | null = null;
    megallok.forEach((m) => {
      if (m.tipus !== "felrako") return;
      if (m.ablakKezdet && (ablak === null || m.ablakKezdet.getTime() < ablak)) ablak = m.ablakKezdet.getTime();
    });
    return { elso: legkorabbiFelrakas.get(fi) ?? null, ablak };
  });

  for (const p of parok) {
    if (fuvarokMegalloi[p.fi][p.mi].tipus !== "lerako") continue;
    if (!felrakasFuvaronkent[p.fi].elso && !felrakoNelkulLerakhat(fuvarokMegalloi[p.fi], !!felrakoIgazolva[p.fi], pontok[0] ?? null)) continue;
    if (!lerakasFelrakasUtan(p.latogatas, felrakasFuvaronkent[p.fi])) continue;
    lefoglal(p);
  }

  return fuvarokMegalloi.map((megallok, fi) =>
    megallok.map((m, mi) => {
      const erintes = parositas.get(`${fi}:${mi}`);
      if (!erintes) return m;

      // Város szintű egyezésnél a látogatás maga is több km-re lehet a
      // városközéptől — ott az állás helyétől kell 3 km-t távolodni.
      const ref = erintes.szint === "varos" ? { lat: erintes.lat, lon: erintes.lon } : { lat: m.lat as number, lon: m.lon as number };
      const tovabbment = pontok.some(
        (p) => p.at > erintes.veg.getTime() && haversineKm(ref.lat, ref.lon, p.lat, p.lon) >= TOVABBHALADAS_TAVOLSAG_KM
      );

      return {
        ...m,
        elhagyva: tovabbment,
        eppenItt: !tovabbment,
        keszForras: tovabbment ? "gps" : m.keszForras,
        tenylegesIdo: erintes.kezdet,
        tenylegesTavozas: tovabbment ? erintes.veg : null,
        // Csak városnév szintjén ismert címnél a koordináta a városközépre
        // mutat, tehát a közeli megállás nem bizonyíték, csak jel.
        bizonytalanFelismeres: m.pontossag !== "pontos",
        varosSzintuEgyezes: erintes.szint === "varos",
      };
    })
  );
}

/**
 * A kézi jelölések ráfűzése a GPS-alapú jelölésre: ha a fuvar Teljesítve
 * (kézi gomb vagy automatikus lezárás), minden megállója kész; ha egy
 * megállót a sofőr (mobil) vagy az iroda (GPS lap) kézzel készre jelölt, az
 * a megálló kész. A kézi jelölés a GPS-nél erősebb bizonyíték, ezért az
 * "éppen itt" állapotot is felülírja. A GPS szerinti tényleges érkezés/
 * távozás időpontja megmarad, ha volt.
 */
export function ratesziKeziJeloleseket(
  megallok: TervezettMegallo[],
  fuvarTeljesitve: boolean,
  keziAllapotok: Map<
    number,
    { kesz: boolean; keszBy: string | null; keszAt?: Date | null; keziErkezes?: Date | null; varakozasKezdete?: Date | null; varakozasVege?: Date | null }
  >
): TervezettMegallo[] {
  return megallok.map((m) => {
    const kezi = keziAllapotok.get(m.index);
    // A várakozás-jelölés és a "Megérkeztem" a kész állapottól független: akkor is látszik, ha a megálló még nincs kész.
    const varakozassal = kezi
      ? {
          ...m,
          varakozasKezdete: kezi.varakozasKezdete ?? null,
          varakozasVege: kezi.varakozasVege ?? null,
          keszAt: kezi.keszAt ?? null,
          keziErkezes: kezi.keziErkezes ?? null,
        }
      : m;
    const keziKesz = fuvarTeljesitve || !!kezi?.kesz;
    if (!keziKesz || m.elhagyva) return varakozassal;
    return { ...varakozassal, elhagyva: true, eppenItt: false, keszForras: "kezi", keszBy: kezi?.keszBy ?? m.keszBy };
  });
}

/** Igaz, ha a fuvar a GPS szerint kész: minden lerakója geokódolható, és a jármű mindegyiket érintette és el is hagyta. */
export function fuvarKeszGpsSzerint(megallok: TervezettMegallo[]): boolean {
  const lerakok = megallok.filter((m) => m.tipus === "lerako");
  return lerakok.length > 0 && lerakok.every((m) => m.lat != null && m.lon != null && m.elhagyva && m.keszForras === "gps");
}

/**
 * Az élő ETA-lánc sorrendje (actions.ts lancoltEloBecsles): a mai, még el nem
 * ért pontok. Egy fuvar pontjai EGYBEN maradnak, útvonal-sorrendben (index);
 * a fuvarok közül előbb a nap végére soroltak kivételével azok, amelyek már
 * elkezdődtek (van elhagyott vagy éppen érintett pontjuk), utánuk a többi a
 * legkorábbi hátralévő tervezett idejük szerint.
 *
 * Korábban a pontok fuvartól függetlenül, a statikus becslés szerint álltak
 * sorba: Gergő 09-29-én a Téglásról Budapestre tartó, már felrakott RBT-fuvar
 * (#284) lerakója a később jövő saját fuvar (#275, Szigetszentmiklós →
 * Tompaládony) két pontja MÖGÉ került, és a budapesti ETA 13:00 helyett
 * 20:50 lett.
 */
export function eloLancSorrend(
  fuvarok: TervezettFuvarSzakasz[],
  maiNapISO: string,
  napVegere: (f: TervezettFuvarSzakasz) => boolean
): { fi: number; mi: number; m: TervezettMegallo }[] {
  const nyitott = fuvarok.map((f, fi) =>
    f.megallok
      .map((m, mi) => ({ fi, mi, m }))
      .filter(({ m }) => !m.elhagyva && !m.eppenItt && budapestNapISO(m.idopont) === maiNapISO)
      .sort((a, b) => a.m.index - b.m.index)
  );
  const kulcs = fuvarok.map((f, fi) => ({
    napVegen: napVegere(f) ? 1 : 0,
    elkezdve: f.megallok.some((m) => m.elhagyva || m.eppenItt) ? 0 : 1,
    elso: nyitott[fi].length ? Math.min(...nyitott[fi].map(({ m }) => m.idopont.getTime())) : Number.MAX_SAFE_INTEGER,
  }));
  return fuvarok
    .map((_, fi) => fi)
    .sort(
      (a, b) =>
        kulcs[a].napVegen - kulcs[b].napVegen ||
        kulcs[a].elkezdve - kulcs[b].elkezdve ||
        kulcs[a].elso - kulcs[b].elso ||
        a - b
    )
    .flatMap((fi) => nyitott[fi]);
}

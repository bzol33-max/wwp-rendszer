import { kalkulacioNettoErtekek } from "@/lib/fuvarozas/afa";
import "server-only";
import { createHash } from "node:crypto";
import { query } from "@/lib/db";
import { kozosKalkulacio, type KozosEredmeny } from "@/lib/fuvarozas2/kalkulator-szamitas";
import { getFuvarBeallitasok, type FuvarBeallitasok } from "@/lib/beallitasok/fuvar";
import { getEurArfolyamok } from "@/lib/fuvarozas/arfolyam";
import { eurAtvaltas } from "@/lib/fuvarozas2/koltseg-szamitas";

// A bérmegbízások kalkulációja tárolva (fuvar_kalkulacio, 2026-09-30):
// Budaházi Zoltán kérése, hogy ami egyszer ki van számolva, rögzüljön, és ne
// lassítsa az oldalt. Az oldal csak OLVAS; számolni a háttér (óránként, a
// modell-szinkron körében) és — egyetlen, épp megnyitott megbízásra — az
// oldal számol, ha még nincs tárolt eredmény.
//
// Elavulás: a bemenet_kulcs a számítás bemenetének ujjlenyomata (megállók,
// díj, kocsi, a hónap — a NAV-ár havonta változik —, a számítás
// beállításai (fuvar_beallitas: napi költség, alap fogyasztás, mérési küszöb,
// tankolási kedvezmény, gázolaj-tartalék, vezetési keret), a verzió). Ha egy
// beállítás változik, minden tárolt kalkuláció elavul és újraszámolódik. Ha a megbízás változik, a kulcs eltér; 7 napnál régebbi eredmény
// is elavult (a mért fogyasztás 14 napos ablakból jön). Elavult eredmény is
// látszik („frissítés alatt”), amíg az új el nem készül.

// 2: árlétra (+10/20/30%, EUR) és EUR-díj átváltása (2026-10-11).
// 3: 2026-12-08 — nettó útdíj és gázolajár (lib/fuvarozas/afa.ts).
// 4: 2026-12-09 — HU-GO a szerelvény valódi méreteivel, komp nélkül (utdijkalkulacio.ts).
const VERZIO = 4;
const ELAVUL_NAP = 7;

export type TaroltKalkulacio = {
  eredmeny: KozosEredmeny | null;
  hiba: string | null;
  szamolvaAt: string;
  elavult: boolean;
};

type Bemenet = { id: string; megallok: string[]; ajanlatFt: number | null; jarmuKod: string | null; honap: string };

/**
 * A megbízás díja Ft-ban: Ft-os díj maga; EUR-os díj a felrakás napi (vagy a
 * legutóbbi közzétett) MNB-árfolyamon (koltseg-szamitas.ts eurAtvaltas). Ha
 * nincs árfolyam, null — a felület ilyenkor „EUR, árfolyam nélkül”-t mutat.
 */
export function dijFtban(dij: number | null, penznem: string, arf: Parameters<typeof eurAtvaltas>[1]): number | null {
  if (!dij) return null;
  if (penznem === "EUR") return eurAtvaltas(Number(dij), arf)?.ft ?? null;
  return Number(dij);
}

async function bemenetek(ids: string[]): Promise<Bemenet[]> {
  if (ids.length === 0) return [];
  const sorok = await query<{ id: string; megallok: string[] | null; felrako: string | null; lerako: string | null; fuvardij: number | null; penznem: string; jarmu_kod: string | null; honap: string; nap: string | null }>(
    `select m.id::text,
       (select array_agg(g.cim_nyers order by g.sorszam) from fuvar_megallok g where g.megbizas_id = m.id and coalesce(g.cim_nyers, '') <> '') as megallok,
       m.felrako, m.lerako, m.fuvardij, coalesce(m.fuvardij_penznem, 'Ft') as penznem, j.kod as jarmu_kod,
       to_char((now() at time zone 'Europe/Budapest')::date, 'YYYY-MM') as honap,
       to_char(m.datum, 'YYYY-MM-DD') as nap
     from fuvar_megbizasok m left join fuvar_jarmuvek j on j.id = m.jarmu_id
     where m.id = any($1::bigint[])`,
    [ids]
  );
  const eurNapok = sorok.filter((s) => s.penznem === "EUR" && s.fuvardij && s.nap).map((s) => s.nap!);
  const arfolyamok = eurNapok.length ? await getEurArfolyamok(eurNapok) : new Map();
  return sorok.map((s) => ({
    id: s.id,
    megallok: s.megallok && s.megallok.length >= 2 ? s.megallok : [s.felrako, s.lerako].filter((x): x is string => !!x?.trim()),
    ajanlatFt: dijFtban(s.fuvardij, s.penznem, s.nap ? arfolyamok.get(s.nap) : null),
    jarmuKod: s.jarmu_kod,
    honap: s.honap,
  }));
}

/** A kalkuláció eredményét befolyásoló beállítások — ezek az ujjlenyomat részei. */
function szamitasiParameterek(p: FuvarBeallitasok) {
  return {
    n: p.napi_koltseg_ft,
    f: p.fogyasztas_alap_l_100km,
    mk: p.meres_min_km,
    tk: p.tankolasi_kedvezmeny_ft_l,
    gt: p.gazolaj_ar_tartalek_ft,
    vz: p.sofor_napi_vezetes_max_perc,
  };
}

function kulcs(b: Bemenet, p: FuvarBeallitasok): string {
  return createHash("sha1")
    .update(JSON.stringify({ v: VERZIO, m: b.megallok, a: b.ajanlatFt, j: b.jarmuKod, h: b.honap, ...szamitasiParameterek(p) }))
    .digest("hex");
}

/** A tárolt kalkulációk (az elavultak is, jelölve). */
export async function getTaroltKalkulaciok(ids: string[]): Promise<Map<string, TaroltKalkulacio>> {
  const ki = new Map<string, TaroltKalkulacio>();
  if (ids.length === 0) return ki;
  const [be, tar, beallitas] = await Promise.all([
    bemenetek(ids),
    query<{ id: string; bemenet_kulcs: string; eredmeny: KozosEredmeny | null; hiba: string | null; szamolva_at: string; regi: boolean }>(
      `select megbizas_id::text as id, bemenet_kulcs, eredmeny, hiba, szamolva_at::text,
         szamolva_at < now() - make_interval(days => $2) as regi
       from fuvar_kalkulacio where megbizas_id = any($1::bigint[])`,
      [ids, ELAVUL_NAP]
    ),
    getFuvarBeallitasok(),
  ]);
  const kulcsok = new Map(be.map((b) => [b.id, kulcs(b, beallitas)]));
  for (const t of tar) {
    // A 2026-12-08 előtti (bruttó) eredmények útdíja és gázolajára nettóra váltva — az átlagok így
    // egységesek, amíg az újraszámolás (VERZIO 3) le nem cseréli őket.
    if (t.eredmeny && !t.eredmeny.netto) {
      const n = kalkulacioNettoErtekek(t.eredmeny);
      t.eredmeny = { ...t.eredmeny, rakottUtdijFt: n.rakottUtdijFt, utdijFt: n.utdijFt, gazolaj: { ...t.eredmeny.gazolaj, ar: n.gazolajAr } };
    }
    ki.set(t.id, { eredmeny: t.eredmeny, hiba: t.hiba, szamolvaAt: t.szamolva_at, elavult: t.regi || kulcsok.get(t.id) !== t.bemenet_kulcs });
  }
  return ki;
}

const folyamatban = new Set<string>();

/** Kiszámolja és eltárolja egy megbízás kalkulációját (a térkép-geometria nélkül). */
export async function szamoldEsTarold(id: string): Promise<TaroltKalkulacio | null> {
  if (folyamatban.has(id)) return null;
  folyamatban.add(id);
  try {
    const [b] = await bemenetek([id]);
    if (!b) return null;
    // A beállítást a számítás ELŐTT olvassuk: ha közben változna, a tárolt
    // kulcs a régi értékhez tartozik, és a következő körben újraszámolódik.
    const beallitas = await getFuvarBeallitasok();
    let eredmeny: KozosEredmeny | null = null;
    let hiba: string | null = null;
    if (b.megallok.length < 2) {
      hiba = "Nincs felrakó és lerakó cím.";
    } else {
      const r = await kozosKalkulacio({ megallok: b.megallok, jarmuKod: b.jarmuKod ?? undefined, ajanlatFt: b.ajanlatFt ?? undefined, vanVisszfuvar: false });
      if (r.ok) eredmeny = { ...r.eredmeny, route: { ...r.eredmeny.route, geometryLonLat: null } };
      else hiba = r.hiba;
    }
    const [sor] = await query<{ szamolva_at: string }>(
      `insert into fuvar_kalkulacio (megbizas_id, bemenet_kulcs, eredmeny, hiba, szamolva_at) values ($1, $2, $3, $4, now())
       on conflict (megbizas_id) do update set bemenet_kulcs = excluded.bemenet_kulcs, eredmeny = excluded.eredmeny, hiba = excluded.hiba, szamolva_at = now()
       returning szamolva_at::text`,
      [id, kulcs(b, beallitas), eredmeny ? JSON.stringify(eredmeny) : null, hiba]
    );
    return { eredmeny, hiba, szamolvaAt: sor.szamolva_at, elavult: false };
  } finally {
    folyamatban.delete(id);
  }
}

/** Az adott megbízások közül a hiányzókat és elavultakat egymás után újraszámolja (háttérben hívandó). */
export async function frissitsKalkulaciokat(ids: string[], korlat = 25): Promise<{ szamolt: number; hibas: number }> {
  const tar = await getTaroltKalkulaciok(ids);
  const kell = ids.filter((id) => !tar.has(id) || tar.get(id)!.elavult).slice(0, korlat);
  let szamolt = 0, hibas = 0;
  for (const id of kell) {
    try {
      const r = await szamoldEsTarold(id);
      if (r?.eredmeny) szamolt++; else if (r) hibas++;
    } catch (err) {
      hibas++;
      console.error(`[kalkulacio-tar] #${id} nem számolható:`, err);
    }
  }
  return { szamolt, hibas };
}

/** A Tervezés által mutatott bérmegbízások: a nyitottak az elmúlt 2 héttől előre. */
export async function tervezettBerMegbizasok(): Promise<string[]> {
  const sorok = await query<{ id: string }>(
    `select id::text from fuvar_megbizasok
     where torolt_at is null and jelleg = 'ber' and allapot in ('ellenorzesre_var', 'tervezett', 'folyamatban')
       and coalesce(lerakas_datum, datum) >= (now() at time zone 'Europe/Budapest')::date - 14
     order by datum`
  );
  return sorok.map((s) => s.id);
}

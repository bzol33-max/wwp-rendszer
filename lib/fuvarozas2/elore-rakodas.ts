import "server-only";
import { unstable_cache } from "next/cache";
import { query } from "@/lib/db";
import { getVehicleTrips } from "@/lib/fuvarozas/ecofleet";
import { epitsIdovonal } from "@/lib/fuvarozas/idovonal";
import { varosNev } from "@/lib/fuvarozas/varos";
import { felrakonalAllt, type AllasSzakasz } from "@/lib/fuvarozas2/elore-rakodas-alap";

/** Egy még le nem jelentett, későbbi napra tervezett felrakás, amiről jel szól, hogy már megtörtént. */
export type EloreRakodas = {
  id: string;
  sofor: string | null;
  partner: string | null;
  utvonal: string;
  /** A felrakás tervezett napja, „YYYY-MM-DD”. */
  tervNap: string;
  /** Mit láttunk: GPS-állás a felrakónál és/vagy a terv napja előtt kelt szállítólevél. */
  jelek: string[];
  /** A jelből vett időpont az egy kattintásos lejelentéshez: a GPS-állás vége, különben a szállítólevél elkészülte — ISO. */
  javasoltIdo: string;
};

const VISSZA_NAP = 3;

/** A kocsi állásai az elmúlt napokból — 10 percig gyorsítótárazva (külső hívás; a lap minden betöltése ne indítsa). */
const allasok = unstable_cache(
  async (objectId: string): Promise<{ kezdet: string; veg: string; idotartamSec: number; lat: number; lon: number }[]> => {
    const most = new Date();
    const trips = await getVehicleTrips(objectId, new Date(most.getTime() - VISSZA_NAP * 86_400_000), most);
    return epitsIdovonal(trips).flatMap((s) => (s.tipus === "allas" ? [{ kezdet: s.kezdet.toISOString(), veg: s.veg.toISOString(), idotartamSec: s.idotartamSec, lat: s.lat, lon: s.lon }] : []));
  },
  ["f2-elore-rakodas-allasok"],
  { revalidate: 600 }
);

const idoHu = (d: Date) => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", weekday: "long", hour: "2-digit", minute: "2-digit" }).format(d);
const oraHu = (d: Date) => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" }).format(d);

/**
 * Előre rakodás gyanúi a „Rám vár” sorhoz: kocsira adott, nyitott fuvar, amelynek első felrakója későbbi
 * napra szól és nincs lejelentve, de (a) a kocsi az elmúlt napokban rakodásnyi ideig állt a felrakónál,
 * vagy (b) saját fuvarnál a párosított szállítólevél a terv napja előtt elkészült (kelt vagy a behúzás napja, amelyik korábbi). Hibánál üres lista.
 */
export async function getEloreRakodasGyanuk(ma: string): Promise<EloreRakodas[]> {
  try {
    const sorok = await query<{
      id: string; sofor: string | null; obj: string | null; partner: string | null; fel: string | null; le: string | null;
      lat: number | null; lon: number | null; terv: string; szl: string | null; szl_kelt: string | null; szl_at: Date | string | null;
    }>(
      `select m.id::text, a.name as sofor, j.ecofleet_object_id as obj, coalesce(p.nev, m.megrendelo) as partner,
              f.cim_nyers as fel, l.cim_nyers as le, f.lat, f.lon, to_char(f.tervezett_nap, 'YYYY-MM-DD') as terv,
              s.bizonylatszam as szl, to_char(s.mikor, 'YYYY-MM-DD') as szl_kelt, s.kesz_at as szl_at
         from fuvar_megbizasok m
         join fuvar_jarmuvek j on j.id = m.jarmu_id
         left join alkalmazottak a on a.id = j.sofor_id
         left join fuvar_partnerek p on p.id = m.partner_id
         join lateral (select g.* from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'felrako' order by g.sorszam limit 1) f on true
         left join lateral (select g.cim_nyers from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'lerako' order by g.sorszam desc limit 1) l on true
         -- A szállítólevél „kelt” napja sokszor maga a szállítás napja (élesben a #466-nál így nem jelzett):
         -- az számít, MIKOR készült el — a behúzás napja (importalva_at) vagy a kelt, amelyik korábbi.
         left join lateral (select x.bizonylatszam, least(x.kelt::date, (x.importalva_at at time zone 'Europe/Budapest')::date) as mikor,
                                    least(x.importalva_at, now()) as kesz_at
                              from szallitolevel_import x
                             where x.megbizas_id = m.id and x.parositas_allapot = 'parositva'
                               and least(x.kelt::date, (x.importalva_at at time zone 'Europe/Budapest')::date) < f.tervezett_nap
                             order by x.importalva_at desc limit 1) s on true
        where m.torolt_at is null and m.allapot in ('tervezett', 'folyamatban')
          and f.sofor_kesz_at is null and f.gps_erkezes is null and f.gps_tavozas is null
          and f.tervezett_nap > $1::date and f.tervezett_nap <= $1::date + 10
        order by f.tervezett_nap, m.id`,
      [ma]
    );
    if (sorok.length === 0) return [];
    const tol = new Date(Date.now() - VISSZA_NAP * 86_400_000);
    const objok = [...new Set(sorok.filter((s) => s.obj && s.lat != null && s.lon != null).map((s) => s.obj!))];
    const gps = new Map<string, AllasSzakasz[]>();
    // A GPS-előzmény nem tarthatja fel a lapot: 3,5 mp után nélküle megyünk tovább (a szállítólevél-jel marad).
    await Promise.race([
      Promise.all(objok.map(async (o) => {
        const a = await allasok(o).catch(() => []);
        gps.set(o, a.map((x) => ({ tipus: "allas", kezdet: new Date(x.kezdet), veg: new Date(x.veg), idotartamSec: x.idotartamSec, lat: x.lat, lon: x.lon })));
      })),
      new Promise((r) => setTimeout(r, 3500)),
    ]);
    const ki: EloreRakodas[] = [];
    for (const s of sorok) {
      const jelek: string[] = [];
      const allt = s.obj && s.lat != null && s.lon != null ? felrakonalAllt(gps.get(s.obj) ?? [], { lat: s.lat, lon: s.lon }, tol) : null;
      if (allt) jelek.push(`a kocsi ${idoHu(allt.kezdet)}–${oraHu(allt.veg)} a felrakónál állt`);
      if (s.szl) jelek.push(`a szállítólevél (${s.szl}) már ${s.szl_kelt?.slice(5).replace("-", ".")}.-én elkészült`);
      if (jelek.length === 0) continue;
      const javasoltIdo = (allt?.veg ?? (s.szl_at ? new Date(s.szl_at) : new Date())).toISOString();
      ki.push({ javasoltIdo, id: s.id, sofor: s.sofor, partner: s.partner, utvonal: `${varosNev(s.fel ?? "") || "?"} → ${varosNev(s.le ?? "") || "?"}`, tervNap: s.terv, jelek });
    }
    return ki;
  } catch (e) {
    console.warn("[elore-rakodas]", e instanceof Error ? e.message : e);
    return [];
  }
}

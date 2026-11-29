// Kocsinként az utolsó lerakó egy adott nap ELŐTT — innen indul a napi sorrend
// láncolása (napi-sorrend.ts kezdoCim). Tervezett adat, nem GPS: így a holnapi
// listához is van kiindulópont, és a Ma oldal és a sofőr app ugyanazt kapja.

import { query } from "@/lib/db";

const VISSZATEKINTES_NAP = 14;

/** Jármű-kód → az utolsó lerakó címe. Hibánál üres: a sorrend a régi szabályra esik vissza. */
export async function kocsikElozoLerakoi(nap: string): Promise<Map<string, string>> {
  try {
    const sorok = await query<{ kod: string; lerako: string }>(
      `select distinct on (j.kod) j.kod, f.lerako
         from fuvar_megbizasok f
         join fuvar_jarmuvek j on j.id = f.jarmu_id
        where f.torolt_at is null and f.statusz is distinct from 'torolt'
          and f.allapot is distinct from 'ellenorzesre_var'
          and coalesce(trim(f.lerako), '') <> ''
          and coalesce(f.lerakas_datum, f.datum) < $1::date
          and coalesce(f.lerakas_datum, f.datum) >= $1::date - $2::int
        order by j.kod, coalesce(f.lerakas_datum, f.datum) desc, f.teljesitve_at desc nulls first, f.id desc`,
      [nap, VISSZATEKINTES_NAP]
    );
    return new Map(sorok.map((s) => [s.kod, s.lerako]));
  } catch (err) {
    console.warn("[sorrend] az előző lerakók nem olvashatók:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

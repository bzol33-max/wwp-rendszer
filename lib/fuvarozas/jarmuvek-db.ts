import "server-only";
import { query } from "@/lib/db";
import { getLastDataCachelve } from "@/lib/ecofleet/kliens";
import {
  SAJAT_JARMUVEK,
  ecofleetKotesRendszamAlapjan,
  jarmuListaBeallitasa,
  jarmuvekSorokbol,
  type JarmuTorzsSor,
  type SajatJarmu,
} from "@/lib/fuvarozas/vehicles";

// A saját járművek a fuvar_jarmuvek táblából (törzsadat, 2026-10-10), kb. 60
// másodperces gyorsítótárral. Ugyanazt az alakot adja, mint a régi
// SAJAT_JARMUVEK konstans, így egy 3./4. jármű pusztán adatként mindenhol
// megjelenik. Ha a DB nem érhető el, a konstans a tartalék — a hívó sosem
// kap hibát.
//
// Az eredményt a vehicles.ts `jarmuLista()` mögé is regisztráljuk, hogy a
// lista-paraméter nélkül hívott kereső segédek (findJarmuInSzoveg,
// resolveJarmu …) is a DB szerinti járműveket lássák.
//
// AZONOSSÁG: sok hívó `resolveJarmu(x) === jarmu` összevetést használ. Ha
// frissítéskor a tartalom nem változott, a RÉGI tömböt (és objektumokat)
// tartjuk meg, hogy egy futó kérés közbeni frissítés ne bontsa meg ezt.

const ERVENYES_MS = 60_000;
const HIBA_UTAN_MS = 15_000;

let cache: { lista: SajatJarmu[]; ujjlenyomat: string; lejar: number } | null = null;
let folyamatban: Promise<SajatJarmu[]> | null = null;

// A 031-es migráció utáni teljes lekérdezés (pótkocsi a fuvar_potkocsik-ból,
// becenév) — és a régi séma szerinti tartalék, ha az oszlopok még nincsenek meg.
const TELJES = `
  select j.id::text, j.kod, j.cimke, j.vontato_rendszam,
         coalesce(p.rendszam, j.potkocsi_rendszam) as potkocsi_rendszam,
         j.irasvaltozatok, j.szin, j.ecofleet_object_id, j.sofor_id::text,
         a.name as sofor_nev, j.sofor_becenev
    from fuvar_jarmuvek j
    left join fuvar_potkocsik p on p.id = j.potkocsi_id
    left join alkalmazottak a on a.id = j.sofor_id
   where j.aktiv
   order by j.id`;
const REGI = `
  select j.id::text, j.kod, j.cimke, j.vontato_rendszam, j.potkocsi_rendszam,
         j.irasvaltozatok, j.szin, j.ecofleet_object_id, j.sofor_id::text,
         a.name as sofor_nev, null::text as sofor_becenev
    from fuvar_jarmuvek j
    left join alkalmazottak a on a.id = j.sofor_id
   where j.aktiv
   order by j.id`;

async function betolt(): Promise<SajatJarmu[]> {
  let sorok: JarmuTorzsSor[] | null = null;
  try {
    sorok = await query<JarmuTorzsSor>(TELJES);
  } catch {
    try {
      sorok = await query<JarmuTorzsSor>(REGI);
    } catch (err) {
      console.warn("[jarmuvek] fuvar_jarmuvek nem olvasható, a beépített listával megyünk:", err instanceof Error ? err.message : err);
    }
  }
  if (sorok && sorok.length > 0) sorok = await ecofleetKotes(sorok);
  if (!sorok || sorok.length === 0) {
    // Átmeneti hibánál az utolsó jó lista marad (a regisztrált lista és a
    // visszaadott lista így mindig ugyanaz — lásd AZONOSSÁG fent).
    if (sorok === null && cache && cache.ujjlenyomat !== "tartalek") {
      cache = { ...cache, lejar: Date.now() + HIBA_UTAN_MS };
      return cache.lista;
    }
    cache = { lista: SAJAT_JARMUVEK, ujjlenyomat: "tartalek", lejar: Date.now() + HIBA_UTAN_MS };
    jarmuListaBeallitasa(SAJAT_JARMUVEK);
    return SAJAT_JARMUVEK;
  }
  const lista = jarmuvekSorokbol(sorok);
  const ujjlenyomat = JSON.stringify(lista);
  if (cache && cache.ujjlenyomat === ujjlenyomat) {
    cache = { ...cache, lejar: Date.now() + ERVENYES_MS };
    return cache.lista;
  }
  cache = { lista, ujjlenyomat, lejar: Date.now() + ERVENYES_MS };
  jarmuListaBeallitasa(lista);
  return lista;
}

// Ecofleet-kötés rendszám alapján: ha egy kocsinak még nincs Ecofleet-
// azonosítója, de az Ecofleet már küldi a vontató rendszámával, beírjuk a
// törzsbe (csak üres mezőbe, kézzel megadottat sosem ír felül). Legfeljebb
// 5 percenként próbálja; Ecofleet- vagy DB-hiba esetén a lista változatlan.
const KOTES_PROBA_MS = 5 * 60_000;
let utolsoKotesProba = 0;

async function ecofleetKotes(sorok: JarmuTorzsSor[]): Promise<JarmuTorzsSor[]> {
  if (!sorok.some((s) => !s.ecofleet_object_id?.trim() && s.vontato_rendszam?.trim())) return sorok;
  if (Date.now() - utolsoKotesProba < KOTES_PROBA_MS) return sorok;
  utolsoKotesProba = Date.now();
  try {
    const { sorok: gps } = await getLastDataCachelve();
    const kotesek = ecofleetKotesRendszamAlapjan(sorok, gps as { objectId: unknown; plate?: unknown }[]);
    if (kotesek.length === 0) return sorok;
    const kesz = new Map<string, string>();
    for (const k of kotesek) {
      const r = await query<{ id: string }>(
        `update fuvar_jarmuvek set ecofleet_object_id = $1
          where id = $2::bigint and (ecofleet_object_id is null or btrim(ecofleet_object_id) = '')
          returning id::text`,
        [k.objectId, k.id]
      );
      if (r.length > 0) {
        kesz.set(k.id, k.objectId);
        console.info(`[jarmuvek] Ecofleet-kötés rendszám alapján: jármű #${k.id} → objektum ${k.objectId}`);
      }
    }
    return sorok.map((s) => (kesz.has(String(s.id)) ? { ...s, ecofleet_object_id: kesz.get(String(s.id))! } : s));
  } catch (err) {
    console.warn("[jarmuvek] Ecofleet-kötés kimaradt:", err instanceof Error ? err.message : err);
    return sorok;
  }
}

/** A saját (aktív) járművek a DB-ből, ~60 s gyorsítótárral; hiba esetén a beépített lista. */
export async function getJarmuvek(): Promise<SajatJarmu[]> {
  if (cache && cache.lejar > Date.now()) return cache.lista;
  if (!folyamatban) folyamatban = betolt().finally(() => { folyamatban = null; });
  return folyamatban;
}

/** Módosítás után (Járművek oldal) azonnal friss lista. */
export function jarmuCacheTorles(): void {
  if (cache) cache = { ...cache, lejar: 0 };
}

// A kocsikártya (Kocsik lap fejléce) Ecofleet-mezői — tiszta számítás, DB és hálózat nélkül (2026-12-05, „8 · Műszerfal-sáv”).
// Alapszabály: hiányzó adat → null (a felület „—”-t ír), SOHA nem kitalált érték.

import { ecofleetIdopont } from "@/lib/ecofleet/szamitas";

const objektum = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const rsz = (p: unknown) => (typeof p === "string" ? p.replace(/[^A-Z0-9]/gi, "").toUpperCase() : "");
function szam(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** A tengelyterhelés-összeg (vontató, kg) e fölött számít rakottnak. Üresen, nyergelt Mega-pótkocsival ~7,1 t (2026-12-05). */
export const RAKOTT_TENGELY_KG = 10_000;

export type KartyaEcofleet = {
  /** Tartályszint literben (getLastData `fuel`). */
  tankL: number | null;
  /** A tachóban lévő / utolsó kártya neve — csak ha a tachó szerint ebben a kocsiban volt. */
  kartyaNev: string | null;
  /** Igaz, ha a tachó-adat ehhez a kocsihoz tartozik (tcoData.lastVehicle = a vontató rendszáma). */
  tachoSajat: boolean;
  /** „áll 47 p óta”, „Vezetés 1 ó 52 p óta”, „jár”. */
  allasSzoveg: string | null;
  /** A mai munkanap kezdete a tachó szerint (tcoData.startOfDay) — csak a kocsi saját tachójából, csak ha mai (Budapest). */
  napKezdete: Date | null;
};

const budapestNap = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(d);

/** 47 → „47 p”, 190 → „3 ó 10 p”, 1 800 → „1 nap 6 ó”. */
export function idotartam(perc: number): string {
  const p = Math.max(0, Math.round(perc));
  if (p < 60) return `${p} p`;
  if (p < 24 * 60) return `${Math.floor(p / 60)} ó ${p % 60} p`;
  const nap = Math.floor(p / 1440);
  const ora = Math.floor((p % 1440) / 60);
  return ora ? `${nap} nap ${ora} ó` : `${nap} nap`;
}

/** Egy getLastData-sorból a kocsikártya mezői. `vontatoRendszam` nélkül a tachó/kártya nem köthető → null. */
export function kartyaEcofleetbol(sor: unknown, vontatoRendszam: string | null, most: Date): KartyaEcofleet {
  if (!objektum(sor)) return { tankL: null, kartyaNev: null, tachoSajat: false, allasSzoveg: null, napKezdete: null };
  const tank = szam(sor.fuel);
  const t = objektum(sor.tcoData) ? sor.tcoData : null;
  const sajat = !!t && !!rsz(vontatoRendszam) && rsz(t.lastVehicle) === rsz(vontatoRendszam);
  const nev = sajat && typeof t?.name === "string" && t.name.trim() ? t.name.trim() : null;
  const jar = String(sor.enginestate) === "1";
  let allas: string | null = null;
  if (!jar) {
    const utolso = ecofleetIdopont(sor.lastEngineOnTime);
    allas = utolso && utolso.getTime() <= most.getTime() ? `áll ${idotartam((most.getTime() - utolso.getTime()) / 60_000)} óta` : "áll";
  } else {
    const kezd = sajat ? ecofleetIdopont(t?.stateBeginTime) : null;
    const allapot = sajat && typeof t?.currentState === "string" ? t.currentState.trim() : "";
    allas = allapot && kezd && kezd.getTime() <= most.getTime() ? `${allapot} ${idotartam((most.getTime() - kezd.getTime()) / 60_000)} óta` : "jár";
  }
  const kezdet = sajat ? ecofleetIdopont(t?.startOfDay) : null;
  const napKezdete = kezdet && kezdet.getTime() <= most.getTime() && budapestNap(kezdet) === budapestNap(most) ? kezdet : null;
  return { tankL: tank !== null && tank >= 0 ? Math.round(tank) : null, kartyaNev: nev, tachoSajat: sajat, allasSzoveg: allas, napKezdete };
}

/**
 * Rakott-e a kocsi a megbízások szerint: van fuvar, amelynek felrakója kész, de nem minden lerakója.
 * A lerakón álló kocsi még rakott (Zoltán szabálya: lerakottnak csak az indulás után számít).
 * 2026-12-07: a tengelyterhelés erre nem jó — raklappal rakottan 7,2 t, Endo-Star áruval 9,2 t, üresen 7,1 t.
 */
export function rakottMegallokbol(sorok: readonly { tipus: string; fuvarId?: string | null; felLe?: string; allapot?: string }[]): "rakott" | "üres" {
  const fuvarok = new Map<string, { fel: boolean; leNyitott: boolean }>();
  for (const r of sorok) {
    if (r.tipus !== "megallo" || !r.fuvarId) continue;
    const f = fuvarok.get(r.fuvarId) ?? { fel: false, leNyitott: false };
    if (r.felLe === "felrako" && r.allapot === "kesz") f.fel = true;
    if (r.felLe === "lerako" && r.allapot !== "kesz") f.leNyitott = true;
    fuvarok.set(r.fuvarId, f);
  }
  return [...fuvarok.values()].some((f) => f.fel && f.leNyitott) ? "rakott" : "üres";
}

/** Tengelyterhelés-összegből „rakott” / „üres”; nincs adat → null. Csak tájékoztató (lásd rakottMegallokbol). */
export function rakomanyTengelybol(osszKg: number | null | undefined): "rakott" | "üres" | null {
  if (osszKg == null || !Number.isFinite(osszKg) || osszKg <= 0) return null;
  return osszKg >= RAKOTT_TENGELY_KG ? "rakott" : "üres";
}

/** Tank színe: 150 l alatt piros, 300 l alatt sárga. */
export function tankSzint(l: number | null): "piros" | "sarga" | null {
  if (l == null) return null;
  return l < 150 ? "piros" : l < 300 ? "sarga" : null;
}

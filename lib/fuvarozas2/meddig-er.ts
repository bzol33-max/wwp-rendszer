import "server-only";
// „Meddig ér ma” a kocsikártyára (2026-12-09): HU-GO útvonal a kocsi GPS-helyétől
// a célig (közbenső megállókkal), a tachó szerinti vezethető idővel. Kocsinként és
// célonként 10 percig gyorsítótárazva; ha a HU-GO 4 mp alatt nem válaszol, a
// számítás a háttérben fut tovább, és a következő frissítéskor jelenik meg.

import { calculateToll, reverseGeocodeCoords, type RoutePoint } from "@/lib/fuvarozas/utdijkalkulacio";
import { szamitsKalibraciot, valasszKalibraciosSzorzot } from "@/lib/fuvarozas/menetido-tanulas";
import { legkozelebbiIndex, meddigEr, type MeddigEredmeny } from "@/lib/fuvarozas2/meddig-er-alap";

export type MeddigCel = { nev: string; pont: RoutePoint; kozbenso: { pont: RoutePoint; rakodasPerc: number }[]; kezdoVarakozasPerc: number };
export type MeddigTacho = { hatraPerc: number; szunetigPerc: number | null; muszakPerc: number | null; hosszabbithat: boolean };
export type MeddigSor = {
  cel: string;
  eredmeny: MeddigEredmeny;
  /** Hol fogy el az idő (település), ha nem ér oda. */
  hol: string | null;
  /** A heti 10 órás hosszabbítással (ha még van). */
  hosszabbitva: (MeddigEredmeny & { hol: string | null }) | null;
};

const ERVENYES_MS = 10 * 60_000;
const VARAKOZAS_MS = 4_000;
const cache = new Map<string, { lejar: number; ertek: MeddigSor | null }>();
const folyamatban = new Map<string, Promise<MeddigSor | null>>();
const holCache = new Map<string, string | null>();

async function hol(p: [number, number]): Promise<string | null> {
  const k = `${p[1].toFixed(2)},${p[0].toFixed(2)}`;
  if (holCache.has(k)) return holCache.get(k) ?? null;
  const cim = await reverseGeocodeCoords(p[1], p[0]).catch(() => null);
  // „3357 Nagyút, M3” → „Nagyút (M3)”
  const rovid = cim ? cim.replace(/^\d{4}\s+/, "").replace(/,\s*(M\d+|\d+\.?\s*sz\.?\s*főút|\d+)\s*$/i, " ($1)").split(",")[0].trim() : null;
  holCache.set(k, rovid);
  return rovid;
}

async function szamol(honnan: RoutePoint, cel: MeddigCel, tacho: MeddigTacho, most: Date): Promise<MeddigSor | null> {
  const r = await calculateToll({
    points: [honnan, ...cel.kozbenso.map((k) => k.pont), cel.pont],
    vehicleCategory: "J5", euroCategory: "EURO6", weight: 40, withGeometry: true,
  });
  const g = r.geometryLonLat;
  if (!g || g.length < 2) return null;
  const szorzo = await szamitsKalibraciot().then((k) => valasszKalibraciosSzorzot(k, most)).catch(() => 1);
  const alap = {
    geometria: g,
    menetPerc: r.durationMin * szorzo,
    kozbenso: cel.kozbenso.map((k) => ({ index: legkozelebbiIndex(g, [k.pont.lon, k.pont.lat]), rakodasPerc: k.rakodasPerc })),
    szunetigPerc: tacho.szunetigPerc,
    muszakPerc: tacho.muszakPerc,
    kezdoVarakozasPerc: cel.kezdoVarakozasPerc,
    most,
  };
  const eredmeny = meddigEr({ ...alap, hatraPerc: tacho.hatraPerc });
  if (!eredmeny) return null;
  let hosszabbitva: MeddigSor["hosszabbitva"] = null;
  if (!eredmeny.hazaer && tacho.hosszabbithat) {
    const h = meddigEr({ ...alap, hatraPerc: tacho.hatraPerc + 60 });
    if (h) hosszabbitva = { ...h, hol: h.hazaer ? null : await hol(h.pont) };
  }
  return { cel: cel.nev, eredmeny, hol: eredmeny.hazaer ? null : await hol(eredmeny.pont), hosszabbitva };
}

/** A kártya egy sora; null, ha (még) nincs eredmény. Soha nem dob. */
export async function meddigErCachelve(kulcsAlap: string, honnan: RoutePoint, cel: MeddigCel, tacho: MeddigTacho, most: Date): Promise<MeddigSor | null> {
  // Kocsinként és célonként egy érték; 10 percenként frissül (a percenkénti lapfrissítés nem hív HU-GO-t).
  const kulcs = `${kulcsAlap}|${cel.nev}|${cel.kozbenso.length}`;
  const c = cache.get(kulcs);
  if (c && c.lejar > Date.now()) return c.ertek;
  let p = folyamatban.get(kulcs);
  if (!p) {
    p = szamol(honnan, cel, tacho, most)
      .catch((err) => {
        console.warn("[meddig-er] kimaradt:", err instanceof Error ? err.message.slice(0, 120) : err);
        return null;
      })
      .then((ertek) => {
        cache.set(kulcs, { lejar: Date.now() + (ertek ? ERVENYES_MS : 60_000), ertek });
        folyamatban.delete(kulcs);
        return ertek;
      });
    folyamatban.set(kulcs, p);
  }
  // Van korábbi érték: azonnal azt adjuk, az új a háttérben készül (a lap nem vár a HU-GO-ra).
  if (c) return c.ertek;
  const ido = new Promise<null>((res) => setTimeout(() => res(null), VARAKOZAS_MS));
  return (await Promise.race([p, ido])) ?? null;
}

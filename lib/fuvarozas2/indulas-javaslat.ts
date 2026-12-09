import "server-only";

// Indulási hely javaslat a kalkulátorhoz (2026-12-09) — a betöltő. Kocsinként a Tervezés
// hét-ütemtervéből (getTervezesHet) a felszabadulás: hol (utolsó tervezett lerakó, fuvar nélkül
// a telephely) és mikor végez — ugyanaz a számítás, amit a Kocsik lap és a korábbi „Merre
// keress” használt (szabadBol). A rangsor a tiszta indulas-javaslat-alap.ts-ben.
// SOHA NEM DOB: hiba vagy időtúllépés esetén üres lista, és a kalkulátor javaslat nélkül megy.

import { geokodolCachelve } from "@/lib/fuvarozas/erintes-felismeres";
import { getIndulasiTelephely } from "@/lib/fuvarozas/telephelyek-db";
import { varosNev } from "@/lib/fuvarozas/varos";
import { getTervezesHet } from "@/lib/fuvarozas2/tervezes-het";
import { szabadBol } from "@/lib/fuvarozas2/kereses-javaslat";
import { rangsorol, type IndulasJavaslat, type KocsiVegzes } from "@/lib/fuvarozas2/indulas-javaslat-alap";

const KORLAT_MS = 8_000;

async function korlattal<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let idozito: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<null>((r) => { idozito = setTimeout(() => r(null), ms); })]);
  } catch {
    return null;
  } finally {
    if (idozito) clearTimeout(idozito);
  }
}

export async function indulasJavaslatok(elsoMegallo: string, felrakasNap: string | null): Promise<IndulasJavaslat[]> {
  try {
    const [het, indulas, felrako] = await Promise.all([
      korlattal(getTervezesHet(), KORLAT_MS),
      korlattal(getIndulasiTelephely(), KORLAT_MS),
      elsoMegallo.trim() ? korlattal(geokodolCachelve(elsoMegallo.trim()), KORLAT_MS) : Promise.resolve(null),
    ]);
    if (!het) return [];
    const tCim = indulas?.cim ?? "4234 Szakoly";
    const tPont = indulas?.lat != null && indulas?.lon != null ? { lat: Number(indulas.lat), lon: Number(indulas.lon) } : null;
    const telephely = { varos: varosNev(tCim) || "Szakoly", pont: tPont };
    const most = `${het.ma}T${het.frissitve}`;
    const vegzesek: KocsiVegzes[] = [];
    for (const k of het.kocsik) {
      const sz = szabadBol(k, het.ma, most, telephely);
      if (!sz) continue;
      vegzesek.push({
        kod: k.kod, sofor: k.sofor, nap: sz.nap, ido: sz.ido,
        // Telephelyen: a teljes cím (a kalkulátor ebből számol); különben a lerakó városa.
        varos: sz.becsult ? tCim : sz.hely.varos,
        pont: sz.hely.pont, telephelyen: sz.becsult,
      });
    }
    return rangsorol(vegzesek, felrako ? { lat: Number(felrako.lat), lon: Number(felrako.lon) } : null, felrakasNap);
  } catch (err) {
    console.warn("[indulas-javaslat] nem készült el:", err instanceof Error ? err.message : err);
    return [];
  }
}

import type { Pecset } from "@/lib/fuvarozas2/kocsi-sinek-alap";
import { PecsetSor, fejsavNev } from "@/components/fuvarozas2/kocsi-sinek";
import type { CSSProperties, ReactNode } from "react";
import st from "@/components/fuvarozas2/ma-het.module.css";
import Link from "next/link";
import { formatFt, formatNap } from "@/components/fuvarozas2/kozos";
import { eFt } from "@/lib/fuvarozas2/kocsi-sinek-alap";
import { megbizasCim, utolsoVaros, varos } from "@/lib/megbizasok/megjelenites";
import { kovetkezoTeendo } from "@/lib/fuvarozas2/megbizas-szuro";
import type { MunkaasztalSor } from "@/lib/fuvarozas2/megbizasok";
import type { PenzJel } from "@/lib/fuvarozas2/penz-lista-alap";
import { cn } from "@/lib/utils";

// A Megbízások asztali életút-tábla kártyája (redesign 4, R1 terv). A közös
// MegbizasKartya (mobil, Ma, kimutatás) érintetlen; ez csak az asztali oszlopoké.

export function AsztalKartya({
  sor,
  ma,
  href,
  penzJel = null,
  kocsi: kocsiJel,
  pecsetek,
  szerkesztheto = false,
  akcio,
}: {
  /** Teendő gomb (Számlázok / Jóváhagy) a kártya jobb alsó sarkában, a linken kívül — nem nyújtja meg a kártyát. */
  akcio?: ReactNode;
  /** A kocsi színe és a sofőr neve: a kártya bal éle és címkéje (2026-12-05, életút nézet új stílusban). */
  kocsi?: { c: string; nev: string };
  /** Pecsétek (a számla előtti fuvaroknál); szerkesztési joggal az első üres kattintható. */
  pecsetek?: Pecset[];
  szerkesztheto?: boolean;
  sor: MunkaasztalSor;
  ma: string;
  href: string;
  /** A legsürgősebb pénz-teendő (lejárt / papír / számlázatlan), ha van. */
  penzJel?: PenzJel | null;
}) {
  const ber = sor.jelleg === "ber";
  const utemezett = sor.elokeszites && !sor.idopont_nyitott && !!sor.elokeszites_jarmu;
  const teendo = utemezett
    ? { szoveg: `ütemezve: ${sor.elokeszites_jarmu} · ${formatNap(sor.felrakas_nap)}`, surgos: false }
    : sor.elokeszites
      ? { szoveg: "előkészítés · kocsira adható", surgos: !sor.elokeszites_jarmu || !sor.felrako || !sor.lerako }
      : kovetkezoTeendo(sor, ma);
  const kocsi = sor.jarmu_cimke ?? sor.jarmu_kod ?? sor.elokeszites_jarmu;
  const utvonal = `${varos(sor.felrako)} → ${utolsoVaros(sor.lerako)}`;

  // Állapot-üzenet: a pénz-jel (lejárt / papír / számlázatlan) elöl, különben a következő teendő.
  const allapot = penzJel
    ? { szoveg: penzJel.szoveg, osztaly: penzJel.szin === "red" ? "text-destructive" : "text-warning" }
    : { szoveg: teendo.szoveg, osztaly: teendo.surgos ? "text-destructive" : "text-muted-foreground" };

  // „9 · Partner-fejsáv” kártya (2026-12-05) — ugyanaz, mint a Kocsik lapon és a kocsis nézetben.
  return (
    <div className={cn(st.kartya, !ber && st.sajat)} style={{ "--kc": kocsiJel?.c ?? "#9aa3ae" } as CSSProperties}>
      <Link href={href} scroll={false} title={[megbizasCim(sor), kocsi, sor.hivatkozas].filter(Boolean).join(" · ") || undefined}
        className="block focus-visible:outline-2 focus-visible:outline-ring">
        <span className={st.fejsav}>
          <b className="min-w-0 truncate font-bold">{fejsavNev(megbizasCim(sor))}</b>
          {kocsiJel ? <span className="shrink-0 rounded px-1 text-[10px] font-extrabold text-white" style={{ background: kocsiJel.c }}>{kocsiJel.nev}</span> : null}
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">#{sor.id}</span>
        </span>
        <span className="block px-2 pt-0.5 text-[13px]">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 truncate font-semibold">{utvonal}</span>
            {ber && sor.fuvardij != null ? <b className="ml-auto shrink-0 tabular-nums" title={formatFt(sor.fuvardij, sor.fuvardij_penznem)}>{rovidDij(Number(sor.fuvardij), sor.fuvardij_penznem)}</b> : null}
          </span>
        </span>
      </Link>
      {/* A pecsétek sora a linken kívül: a teendő gombja (Számlázok / Jóváhagy) a sorban áll, nem a pecsétekre csúszva. */}
      <div className="flex items-center gap-1.5 px-2 pb-1">
        {pecsetek ? <PecsetSor pecsetek={pecsetek} lejelent={szerkesztheto && sor.allapot !== "ellenorzesre_var" ? { fuvarId: sor.id, felrako: varos(sor.felrako), lerako: utolsoVaros(sor.lerako) } : undefined} /> : <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatNap(sor.felrakas_nap)}</span>}
        {akcio ? <span className="ml-auto flex shrink-0 gap-1">{akcio}</span> : <span className={cn("min-w-0 truncate text-[11px] font-medium", allapot.osztaly)} title={allapot.szoveg}>{allapot.szoveg}</span>}
      </div>
    </div>
  );
}

/** Rövid díj a keskeny kártyára: „178 e Ft” / „300 €”; a pontos összeg az egér alatt. */
function rovidDij(osszeg: number, penznem: string | null | undefined): string {
  return (penznem || "").toUpperCase() === "EUR" ? `${Math.round(osszeg).toLocaleString("hu-HU")} €` : eFt(osszeg);
}

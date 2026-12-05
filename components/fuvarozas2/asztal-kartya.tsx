import type { Pecset } from "@/lib/fuvarozas2/kocsi-sinek-alap";
import { PecsetSor } from "@/components/fuvarozas2/kocsi-sinek";
import Link from "next/link";
import { formatFt, formatNap } from "@/components/fuvarozas2/kozos";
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
}: {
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

  return (
    <Link
      href={href}
      scroll={false}
      title={[kocsi, sor.hivatkozas].filter(Boolean).join(" · ") || undefined}
      style={{ borderLeftColor: kocsiJel?.c ?? (ber ? "#9aa3ae" : "#1d7a2a") }}
      className={cn("block rounded-lg border border-foreground/10 border-l-4 px-2 py-1.5 text-[13px] shadow-[0_3px_8px_-4px_rgba(30,50,90,.35)] focus-visible:outline-2 focus-visible:outline-ring", ber ? "bg-white" : "bg-[#eaf6ec]")}
    >
      <div className="flex items-baseline justify-between gap-1.5">
        <strong className="min-w-0 truncate font-semibold">{megbizasCim(sor)}</strong>
        {kocsiJel
          ? <span className="shrink-0 rounded px-1.5 py-px text-[10px] font-extrabold text-white" style={{ background: kocsiJel.c }}>{kocsiJel.nev}</span>
          : <span className="shrink-0 text-[10px] text-muted-foreground">{kocsi ?? "nincs kocsi"}</span>}
      </div>
      <div className="truncate text-xs">
        {utvonal} <span className="text-muted-foreground">#{sor.id}</span>
        {ber ? <b className="tabular-nums"> · {formatFt(sor.fuvardij, sor.fuvardij_penznem)}</b> : <span className="font-semibold text-[#1d7a2a]"> · saját</span>}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1.5">
        {pecsetek ? <PecsetSor pecsetek={pecsetek} kicsi lejelent={szerkesztheto && sor.allapot !== "ellenorzesre_var" ? { fuvarId: sor.id, felrako: varos(sor.felrako), lerako: utolsoVaros(sor.lerako) } : undefined} /> : <span className="text-[11px] tabular-nums text-muted-foreground">{formatNap(sor.felrakas_nap)}</span>}
        {pecsetek ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatNap(sor.felrakas_nap)}</span> : <span className={cn("min-w-0 truncate text-right text-[11px] font-medium", allapot.osztaly)}>{allapot.szoveg}</span>}
      </div>
      {pecsetek ? <div className={cn("truncate text-[11px] font-medium", allapot.osztaly)}>{allapot.szoveg}</div> : null}
    </Link>
  );
}

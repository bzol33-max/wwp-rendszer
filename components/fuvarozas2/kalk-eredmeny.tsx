"use client";

// Kalkulátor eredmény-kártya (2026-12-09, Zoltán: „tervezd újra teljesen, sok helyet foglal,
// sokkal informatívabb legyen; lássam külön a megbízás és az üres odaút/hazaút távolságát és
// számait”). 5 élő tervből az „1 · Sáv + tábla” lett a végleges: arányos sáv (üres–megbízás–
// üres), szakaszonként km · idő · útdíj · üzemanyag, összesen, Ft/rakott km és az árlétra.

import type { ReactNode } from "react";
import type { KozosEredmeny } from "@/lib/fuvarozas2/kalkulator";
import type { KalkSzakasz } from "@/lib/fuvarozas2/kalkulator-szamitas";
import { cn } from "@/lib/utils";

const szam = (n: number) => Math.round(n).toLocaleString("hu-HU");
const ft = (n: number) => `${szam(n)} Ft`;
const ido = (perc: number) => `${Math.floor(perc / 60)}:${String(Math.round(perc % 60)).padStart(2, "0")}`;
const varos = (c: string) => c.split(",")[0].replace(/^\d{4}\s+/, "").split(" ").slice(0, 2).join(" ");

const NEV: Record<KalkSzakasz["tipus"], string> = { oda: "Odaút üresen", rakott: "Megbízás", haza: "Hazaút üresen" };
const SZIN: Record<KalkSzakasz["tipus"], string> = { oda: "bg-amber-400", rakott: "bg-primary", haza: "bg-amber-300" };
const SZOVEG: Record<KalkSzakasz["tipus"], string> = { oda: "text-amber-700", rakott: "text-primary", haza: "text-amber-700" };
const MIN_SZIN: Record<string, string> = {
  veszteseges: "bg-[var(--f2-red-l)] text-[var(--f2-red)]", hatareset: "bg-[var(--f2-amb-l)] text-[var(--f2-amb)]", ajanlott: "bg-[var(--f2-mint-l)] text-[var(--f2-mint)]",
};
const MIN_NEV: Record<string, string> = { veszteseges: "veszteséges", hatareset: "határeset", ajanlott: "ajánlott" };

type Adat = {
  sz: KalkSzakasz[];
  km: number; perc: number; utdij: number; uzem: number; napi: number; ossz: number;
  ftKm: number | null; uresPct: number; fokok: { szazalek: number; ft: number; eur: number | null }[];
};

/** Régi (szakaszok nélküli) eredménynél: a megbízás és az üres km együtt, a többi a teljes összegből. */
function adat(e: KozosEredmeny): Adat {
  const o = e.onkoltseg;
  const uzemKm = (km: number) => Math.round((km * e.fogyasztasL100 / 100) * e.gazolaj.ar);
  const sz: KalkSzakasz[] = e.szakaszok?.length ? e.szakaszok : [
    ...(e.uresKm > 0 ? [{ tipus: "oda" as const, honnan: "üres", hova: e.stops[0]?.label ?? "", km: e.uresKm, perc: 0, utdijFt: Math.max(0, e.utdijFt - e.rakottUtdijFt), uzemanyagFt: uzemKm(e.uresKm) }] : []),
    { tipus: "rakott" as const, honnan: e.stops[0]?.label ?? "", hova: e.stops[e.stops.length - 1]?.label ?? "", km: e.rakottKm, perc: e.menetidoPerc, utdijFt: e.rakottUtdijFt, uzemanyagFt: uzemKm(e.rakottKm) },
  ];
  const km = sz.reduce((a, s) => a + s.km, 0);
  const ures = sz.filter((s) => s.tipus !== "rakott").reduce((a, s) => a + s.km, 0);
  return {
    sz, km, perc: sz.reduce((a, s) => a + s.perc, 0), utdij: o.utdijFt, uzem: o.uzemanyagFt, napi: o.napiFt, ossz: o.osszesenFt,
    ftKm: o.ftPerRakottKm, uresPct: km > 0 ? Math.round((ures / km) * 100) : 0, fokok: e.letra?.fokok ?? [],
  };
}

function Fejlec({ e, jarmuCimke, jobb }: { e: KozosEredmeny; jarmuCimke: string | null; jobb?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="truncate font-bold">{e.stops.map((s) => varos(s.label)).join(" → ")}</h3>
        <p className="truncate text-[11px] text-muted-foreground">
          {jarmuCimke ?? "flotta-átlag"} · {e.napok} nap · {e.fogyasztasL100} l/100 · gázolaj {e.gazolaj.ar} Ft/l · nettó
          {e.netto ? "" : " · régi, bruttó számítás"}
        </p>
      </div>
      {jobb}
    </div>
  );
}

function Ajanlat({ e }: { e: KozosEredmeny }) {
  const s = e.megbizoiAjanlat;
  if (!s) return null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-1.5 text-xs">
      <span>Megbízó: <b className="tabular-nums">{ft(s.dijFt)}</b> · {szam(s.ftKm)} Ft/km · eredmény <b className="tabular-nums">{ft(s.eredmenyFt)}</b></span>
      <span className={cn("rounded-full px-2 py-0.5 font-bold", MIN_SZIN[s.minosites])}>{MIN_NEV[s.minosites]} {s.marginSzazalek >= 0 ? "+" : ""}{s.marginSzazalek}%</span>
    </div>
  );
}

function Letra({ a, kompakt = false }: { a: Adat; kompakt?: boolean }) {
  if (!a.fokok.length) return null;
  return (
    <div className={cn("flex gap-1.5", kompakt ? "flex-wrap" : "")}>
      {a.fokok.map((f) => (
        <div key={f.szazalek} className={cn("flex-1 rounded-lg px-2 py-1 text-center ring-1 ring-foreground/10", f.szazalek === 20 && "bg-primary/10 ring-primary/40")}>
          <div className="text-[10px] font-semibold text-muted-foreground">+{f.szazalek}%</div>
          <div className="font-mono text-sm font-bold tabular-nums">{szam(f.ft / 1000)} e</div>
          {f.eur != null ? <div className="text-[10px] tabular-nums text-muted-foreground">{szam(f.eur)} €</div> : null}
        </div>
      ))}
    </div>
  );
}

function Reszlet({ e }: { e: KozosEredmeny }) {
  return (
    <details className="text-[11px] text-muted-foreground">
      <summary className="cursor-pointer select-none">Részletek</summary>
      <p className="mt-1">Üzemanyag: {szam(e.literek)} l · {e.fogyasztasL100} l/100 km ({e.fogyasztasForras}) · {e.gazolaj.ar} Ft/l nettó = (NAV {e.gazolaj.navAr} − {e.gazolaj.kedvezmeny} Ft/l) / 1,27, {e.gazolaj.cimke}{e.gazolaj.friss ? "" : " (nem sikerült frissíteni)"}.</p>
      <p>Napi költség: {e.napok} nap × 50 000 Ft (sofőr + kocsi). Útdíj: HU-GO, J5, nettó.</p>
      {e.figyelmeztetesek.length ? <ul className="mt-1 list-disc pl-4 text-[var(--f2-amb)]">{e.figyelmeztetesek.map((f) => <li key={f}>{f}</li>)}</ul> : null}
    </details>
  );
}

// Arányos sáv + szakasz-tábla + árlétra.
function SavTabla({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Fejlec e={e} jarmuCimke={jarmuCimke} jobb={<div className="text-right"><div className="text-[10px] text-muted-foreground">önköltség</div><div className="font-mono text-lg font-bold tabular-nums">{ft(a.ossz)}</div></div>} />
      <div className="flex h-7 overflow-hidden rounded-lg text-[11px] font-bold text-white">
        {a.sz.map((s, i) => (
          <div key={i} className={cn("flex items-center justify-center px-1", SZIN[s.tipus])} style={{ width: `${Math.max(8, (s.km / a.km) * 100)}%` }}>
            {szam(s.km)} km
          </div>
        ))}
      </div>
      <table className="w-full text-xs tabular-nums">
        <thead className="text-[10px] text-muted-foreground"><tr><th className="text-left font-medium">Szakasz</th><th className="text-right font-medium">km</th><th className="text-right font-medium">idő</th><th className="text-right font-medium">útdíj</th><th className="text-right font-medium">üzemanyag</th></tr></thead>
        <tbody>
          {a.sz.map((s, i) => (
            <tr key={i} className="border-t border-foreground/5">
              <td className="py-1"><span className={cn("font-semibold", SZOVEG[s.tipus])}>{NEV[s.tipus]}</span> <span className="text-muted-foreground">{varos(s.honnan)} → {varos(s.hova)}</span></td>
              <td className="text-right">{szam(s.km)}</td><td className="text-right">{s.perc ? ido(s.perc) : "—"}</td><td className="text-right">{szam(s.utdijFt)}</td><td className="text-right">{szam(s.uzemanyagFt)}</td>
            </tr>
          ))}
          <tr className="border-t border-foreground/15 font-bold"><td className="py-1">Összesen <span className="font-normal text-muted-foreground">· üres {a.uresPct}% · napi {ft(a.napi)}</span></td><td className="text-right">{szam(a.km)}</td><td className="text-right">{ido(a.perc)}</td><td className="text-right">{szam(a.utdij)}</td><td className="text-right">{szam(a.uzem)}</td></tr>
        </tbody>
      </table>
      <div className="flex items-center gap-2">
        <div className="shrink-0 text-xs"><b className="tabular-nums">{a.ftKm != null ? szam(a.ftKm) : "—"}</b> <span className="text-muted-foreground">Ft / rakott km</span></div>
        <div className="flex-1"><Letra a={a} /></div>
      </div>
      <Ajanlat e={e} />
      <Reszlet e={e} />
    </div>
  );
}

export function KalkEredmeny({ e, jarmuCimke }: { e: KozosEredmeny; jarmuCimke: string | null }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-foreground/10 bg-card p-3 text-sm">
      <SavTabla e={e} a={adat(e)} jarmuCimke={jarmuCimke} />
    </div>
  );
}

"use client";

// Kalkulátor eredmény-kártya (2026-12-09, Zoltán: „tervezd újra teljesen, sok helyet foglal,
// sokkal informatívabb legyen; lássam külön a megbízás távolságát és a lerakóig/felrakóig
// lévő üres távolságot, mindkettőnél a számokat” — 5 terv). IDEIGLENES: a kártya tetején
// 1–5 között lehet váltani (a választás a böngészőben megmarad); a döntés után a nem
// választott tervek törlődnek. A rácsok oszlopai inline stílusban vannak: a Térkép · Ajánlat lap
// keskeny paneljén a `grid-cols-*` osztályokat egy lapszintű szabály egy oszlopba teszi.

import { useEffect, useState, type ReactNode } from "react";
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

// ───────────────────────── 1 · Arányos sáv + tábla ─────────────────────────
function Terv1({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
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

// ───────────────────────── 2 · Útvonal-lánc + összegző oszlop ─────────────────────────
function Terv2({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
  const pontok = [a.sz[0].honnan, ...a.sz.map((s) => s.hova)];
  return (
    <div className="flex flex-col gap-2.5">
      <Fejlec e={e} jarmuCimke={jarmuCimke} />
      <div className="grid gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr) 150px" }}>
        <ol className="flex flex-col text-xs">
          {pontok.map((p, i) => (
            <li key={i} className="flex flex-col">
              <div className="flex items-center gap-2 font-semibold"><span className="size-2.5 shrink-0 rounded-full bg-foreground" />{varos(p)}</div>
              {a.sz[i] ? (
                <div className={cn("ml-[4px] border-l-2 py-1 pl-3", a.sz[i].tipus === "rakott" ? "border-primary" : "border-dashed border-amber-400")}>
                  <span className={cn("font-semibold", SZOVEG[a.sz[i].tipus])}>{NEV[a.sz[i].tipus]}</span>
                  <span className="tabular-nums"> · <b>{szam(a.sz[i].km)} km</b> · {a.sz[i].perc ? ido(a.sz[i].perc) : "—"} · útdíj {szam(a.sz[i].utdijFt)} · üa. {szam(a.sz[i].uzemanyagFt)} Ft</span>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-1.5 rounded-xl bg-muted/50 p-2.5 text-xs">
          <div className="text-[10px] text-muted-foreground">Önköltség</div>
          <div className="font-mono text-lg font-bold tabular-nums">{ft(a.ossz)}</div>
          <div className="tabular-nums">{a.ftKm != null ? szam(a.ftKm) : "—"} <span className="text-muted-foreground">Ft/rakott km</span></div>
          <div className="tabular-nums">{szam(a.km)} km · {ido(a.perc)} <span className="text-muted-foreground">· üres {a.uresPct}%</span></div>
          <div className="mt-1 flex flex-col gap-1">
            {a.fokok.map((f) => <div key={f.szazalek} className={cn("flex justify-between rounded px-1.5", f.szazalek === 20 && "bg-primary/10 font-bold")}><span>+{f.szazalek}%</span><span className="tabular-nums">{szam(f.ft)}</span></div>)}
          </div>
        </div>
      </div>
      <Ajanlat e={e} />
      <Reszlet e={e} />
    </div>
  );
}

// ───────────────────────── 3 · Szakasz-kártyák ─────────────────────────
function Terv3({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Fejlec e={e} jarmuCimke={jarmuCimke} />
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${a.sz.length}, minmax(0, 1fr))` }}>
        {a.sz.map((s, i) => (
          <div key={i} className={cn("rounded-xl p-2.5 text-xs ring-1", s.tipus === "rakott" ? "bg-primary/5 ring-primary/30" : "bg-amber-50 ring-amber-200")}>
            <div className={cn("text-[10px] font-bold uppercase tracking-wide", SZOVEG[s.tipus])}>{NEV[s.tipus]}</div>
            <div className="truncate text-[11px] text-muted-foreground">{varos(s.honnan)} → {varos(s.hova)}</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums">{szam(s.km)}<span className="text-xs font-normal"> km</span></div>
            <div className="tabular-nums text-muted-foreground">{s.perc ? ido(s.perc) : "—"} óra</div>
            <div className="mt-1 flex justify-between tabular-nums"><span className="text-muted-foreground">útdíj</span>{szam(s.utdijFt)}</div>
            <div className="flex justify-between tabular-nums"><span className="text-muted-foreground">üzemanyag</span>{szam(s.uzemanyagFt)}</div>
            <div className="flex justify-between border-t border-foreground/10 font-bold tabular-nums"><span>költség</span>{szam(s.utdijFt + s.uzemanyagFt)}</div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 rounded-xl bg-foreground px-3 py-2 text-background">
        <div className="text-xs tabular-nums">{szam(a.km)} km · {ido(a.perc)} · üres {a.uresPct}% · + napi {ft(a.napi)}</div>
        <div className="text-right"><span className="text-[10px] opacity-70">önköltség </span><b className="font-mono tabular-nums">{ft(a.ossz)}</b><span className="text-[10px] opacity-70"> · {a.ftKm != null ? szam(a.ftKm) : "—"} Ft/rkm</span></div>
      </div>
      <Letra a={a} />
      <Ajanlat e={e} />
      <Reszlet e={e} />
    </div>
  );
}

// ───────────────────────── 4 · Döntés-fókusz ─────────────────────────
function Terv4({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
  const javasolt = a.fokok.find((f) => f.szazalek === 20);
  const tile = (cim: string, ertek: string, al: string, kiemelt = false) => (
    <div className={cn("rounded-xl p-2.5", kiemelt ? "bg-primary text-primary-foreground" : "bg-muted/60")}>
      <div className={cn("text-[10px] font-semibold uppercase tracking-wide", kiemelt ? "opacity-80" : "text-muted-foreground")}>{cim}</div>
      <div className="font-mono text-lg font-bold tabular-nums">{ertek}</div>
      <div className={cn("text-[10px]", kiemelt ? "opacity-80" : "text-muted-foreground")}>{al}</div>
    </div>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <Fejlec e={e} jarmuCimke={jarmuCimke} />
      <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        {tile("Önköltség", ft(a.ossz), `${a.ftKm != null ? szam(a.ftKm) : "—"} Ft / rakott km`)}
        {tile("Javasolt ár +20%", javasolt ? ft(javasolt.ft) : "—", javasolt?.eur != null ? `${szam(javasolt.eur)} € · +10%: ${szam(a.fokok[0]?.ft ?? 0)}` : "árlétra", true)}
        {tile("Üres km", `${a.uresPct}%`, `${szam(a.km - (a.sz.find((s) => s.tipus === "rakott")?.km ?? 0))} km a ${szam(a.km)}-ből`)}
      </div>
      <div className="flex flex-col divide-y divide-foreground/5 text-xs">
        {a.sz.map((s, i) => (
          <div key={i} className="flex items-center gap-2 py-1.5">
            <span className={cn("h-6 w-1.5 shrink-0 rounded-full", SZIN[s.tipus])} />
            <span className="w-28 shrink-0 font-semibold">{NEV[s.tipus]}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{varos(s.honnan)} → {varos(s.hova)}</span>
            <span className="w-16 text-right font-bold tabular-nums">{szam(s.km)} km</span>
            <span className="w-10 text-right tabular-nums text-muted-foreground">{s.perc ? ido(s.perc) : "—"}</span>
            <span className="w-20 text-right tabular-nums">{ft(s.utdijFt + s.uzemanyagFt)}</span>
          </div>
        ))}
        <div className="flex items-center gap-2 py-1.5 text-muted-foreground">
          <span className="h-6 w-1.5 shrink-0" /><span className="flex-1">Napi költség (sofőr + kocsi) · {e.napok} nap</span><span className="w-20 text-right tabular-nums">{ft(a.napi)}</span>
        </div>
      </div>
      <Ajanlat e={e} />
      <Reszlet e={e} />
    </div>
  );
}

// ───────────────────────── 5 · Sűrű táblázat ─────────────────────────
function Terv5({ e, a, jarmuCimke }: { e: KozosEredmeny; a: Adat; jarmuCimke: string | null }) {
  const sor = (kulcs: string, cim: ReactNode, km: string, ido_: string, utdij: string, uzem: string, ossz: string, kiemelt = false) => (
    <tr key={kulcs} className={cn("border-t border-foreground/5", kiemelt && "border-foreground/20 font-bold")}>
      <td className="py-1 pr-2">{cim}</td><td className="text-right">{km}</td><td className="text-right">{ido_}</td><td className="text-right">{utdij}</td><td className="text-right">{uzem}</td><td className="text-right">{ossz}</td>
    </tr>
  );
  return (
    <div className="flex flex-col gap-2">
      <Fejlec e={e} jarmuCimke={jarmuCimke} />
      <table className="w-full text-xs tabular-nums">
        <thead className="text-[10px] text-muted-foreground">
          <tr><th className="text-left font-medium">Nettó</th><th className="text-right font-medium">km</th><th className="text-right font-medium">idő</th><th className="text-right font-medium">útdíj</th><th className="text-right font-medium">üzemanyag</th><th className="text-right font-medium">költség</th></tr>
        </thead>
        <tbody>
          {a.sz.map((s, i) => sor(`sz${i}`,
            <><span className={cn("font-semibold", SZOVEG[s.tipus])}>{NEV[s.tipus]}</span><span className="block text-[10px] text-muted-foreground">{varos(s.honnan)} → {varos(s.hova)}</span></>,
            szam(s.km), s.perc ? ido(s.perc) : "—", szam(s.utdijFt), szam(s.uzemanyagFt), szam(s.utdijFt + s.uzemanyagFt)))}
          {sor("napi", <span className="text-muted-foreground">Napi költség · {e.napok} nap</span>, "", "", "", "", szam(a.napi))}
          {sor("ossz", "Önköltség", szam(a.km), ido(a.perc), szam(a.utdij), szam(a.uzem), szam(a.ossz), true)}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-muted/50 px-3 py-1.5 text-xs tabular-nums">
        <span><b>{a.ftKm != null ? szam(a.ftKm) : "—"}</b> Ft/rakott km</span>
        <span>üres <b>{a.uresPct}%</b></span>
        {a.fokok.map((f) => <span key={f.szazalek} className={f.szazalek === 20 ? "font-bold text-primary" : ""}>+{f.szazalek}%: {szam(f.ft)}{f.eur != null ? ` / ${szam(f.eur)} €` : ""}</span>)}
      </div>
      <Ajanlat e={e} />
      <Reszlet e={e} />
    </div>
  );
}

const TERVEK = [
  { n: 1, nev: "Sáv + tábla", C: Terv1 },
  { n: 2, nev: "Útvonal-lánc", C: Terv2 },
  { n: 3, nev: "Szakasz-kártyák", C: Terv3 },
  { n: 4, nev: "Döntés-fókusz", C: Terv4 },
  { n: 5, nev: "Sűrű táblázat", C: Terv5 },
];
const TAR = "wwp-f2-kalk-eredmeny-terv";

export function KalkEredmeny({ e, jarmuCimke }: { e: KozosEredmeny; jarmuCimke: string | null }) {
  const [terv, setTerv] = useState(1);
  useEffect(() => {
    let el = true;
    Promise.resolve().then(() => {
      try { const t = Number(localStorage.getItem(TAR)); if (el && t >= 1 && t <= TERVEK.length) setTerv(t); } catch { /* nincs tároló */ }
    });
    return () => { el = false; };
  }, []);
  const valt = (n: number) => { setTerv(n); try { localStorage.setItem(TAR, String(n)); } catch { /* nincs tároló */ } };
  const a = adat(e);
  const T = TERVEK.find((t) => t.n === terv) ?? TERVEK[0];
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-foreground/10 bg-card p-3 text-sm">
      <nav className="flex flex-wrap items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] ring-1 ring-amber-200" aria-label="Eredmény-tervek">
        <b className="mr-1 text-amber-900">Terv:</b>
        {TERVEK.map((t) => (
          <button key={t.n} type="button" onClick={() => valt(t.n)}
            className={cn("rounded-full px-2 py-0.5 font-semibold", t.n === terv ? "bg-amber-600 text-white" : "text-amber-900 hover:bg-amber-100")}>
            {t.n === terv ? `${t.n} · ${t.nev}` : t.n}
          </button>
        ))}
      </nav>
      <T.C e={e} a={a} jarmuCimke={jarmuCimke} />
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { MaVaszon } from "@/lib/fuvarozas2/ma-vaszon";
import type { TervezesHet } from "@/lib/fuvarozas2/tervezes-het";
import type { BejovoSor } from "@/lib/fuvarozas2/tervezo";
import type { Jegy } from "@/lib/fuvarozas2/kocsi-sinek";
import { SzamlazasiSegedGomb } from "@/components/fuvarozas2/szamlazasi-seged";
import { varosNev } from "@/lib/fuvarozas/varos";
import { napCimke as relNap } from "@/lib/fuvarozas2/kocsi-sav-alap";
import { napNevHosszu } from "@/lib/fuvarozas2/ma-het-alap";
import { NyugtaGomb, VisszavonGomb } from "@/components/fuvarozas2/elteres-nyugta";
import { BejovoGombok, KocsiraGomb } from "@/components/fuvarozas2/ma-het-gombok";
import { FO_GOMB, MASODLAGOS_GOMB } from "@/components/fuvarozas2/ma-het-stilus";

// Ma + hét lap: a „Rám vár” sáv. Szerver-komponens; a
// gombok a meglévő szerver-akciókat hívják (ma-het-gombok.tsx, elteres-nyugta.tsx,
// ajanlat-gombok.tsx), új adatforrás nincs.

const MEDDO = "text-[#6E6E73]";
const reszlet = (id: string) => `/fuvarozas2/megbizasok?reszlet=${id}`;
const hoNap = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.`;

const MINOSITES: Record<string, string> = {
  veszteseges: "text-[var(--f2-red)]",
  hatareset: "text-[var(--f2-amb)]",
  ajanlott: "text-foreground",
};
const MINOSITES_NEV: Record<string, string> = { veszteseges: "veszteséges", hatareset: "határeset", ajanlott: "ajánlott" };

// ───────────────────────── Rám vár ─────────────────────────

/** A „Rám vár” sáv nyers listái. */
export function dontLista(adat: MaVaszon, het: TervezesHet | null, bejovo: BejovoSor[]) {
  const elteresBadge = adat.elteresek.map((e) => e.badge);
  const kockazat = adat.kocsik.flatMap((k) =>
    (k.jelzesek ?? [])
      .filter((j) => !elteresBadge.some((b) => j.szoveg.startsWith(b)))
      .map((j) => ({ kocsi: k.kod ?? k.cimke, sofor: k.sofor ?? k.cimke, szin: j.szin, szoveg: j.szoveg }))
  );
  const hatarido = [...bejovo].sort((a, b) => a.felrakasNap.localeCompare(b.felrakasNap));
  const ismert = new Set(adat.kocsiNelkul.map((s) => s.id));
  // Ami a „Javaslat · elvinni való”-ban kocsit is kap, az nem jelenik meg kétszer (2026-11-13: Szigetszentmiklós → Tompaládony).
  const javaslatIds = new Set(adat.elvinni.map((e) => e.id));
  const kocsiraVar = [
    ...adat.kocsiNelkul.map((s) => ({ id: s.id, partner: s.partner, utvonal: s.utvonal, nap: s.nap })),
    ...(het?.kiosztatlan.flat() ?? [])
      .filter((f, i, t) => !ismert.has(f.id) && t.findIndex((x) => x.id === f.id) === i)
      .map((f) => ({ id: f.id, partner: f.cim, utvonal: `${f.felVaros} → ${f.leVaros}`, nap: f.felNap as string | null })),
  ].filter((s) => !javaslatIds.has(s.id));
  // Elvinni való: a Ma-vászon listája, a hét legjobb helyével kiegészítve (★ = útba eső).
  const legjobbById = new Map<string, NonNullable<TervezesHet["elvinni"][number][number]["legjobb"]>>();
  for (const nap of het?.elvinni ?? []) for (const e of nap) if (e.legjobb && !legjobbById.has(e.id)) legjobbById.set(e.id, e.legjobb);
  const javaslat = adat.elvinni
    .map((e) => ({ ...e, legjobb: legjobbById.get(e.id) ?? null }))
    .sort((a, b) => Number(!!b.legjobb?.utbaEso) - Number(!!a.legjobb?.utbaEso));
  const db = adat.elteresek.length + kockazat.length + hatarido.length + kocsiraVar.length + javaslat.length;
  return { kockazat, hatarido, kocsiraVar, javaslat, db };
}

type Varo = { kulcs: string; szin: "red" | "amber"; cimke: string; cim: string; href?: string | null; also?: ReactNode; gombok?: ReactNode };

/**
 * „Rám vár” — az EGYETLEN teendő-lista a lapon (2026-12-03, a korábbi négy
 * jelzés-hely helyett: címkesor, sárga sáv, „Most dönts” fül, oszlop-alj).
 * Minden tételen „Láttam”: aznap eltűnik, és csak akkor jön vissza, ha
 * súlyosabb lett (sárgából piros). A tény (hol jár a kocsi, mikor ér oda) a
 * kocsi oszlopában látszik, ide csak az kerül, amivel tenni kell valamit.
 * A rés nem teendő, hanem lehetőség — az a kocsi napjában látszik, fuvart hozzá az Ajánlat lapon lehet keresni.
 */
export function RamVar({ adat, het, bejovo, jegyek, szerk, fuvarozas }: {
  adat: MaVaszon;
  het: TervezesHet | null;
  bejovo: BejovoSor[];
  jegyek: Jegy[];
  szerk: boolean;
  fuvarozas: boolean;
}) {
  const l = dontLista(adat, het, bejovo);
  const t: Varo[] = [];
  for (const e of [...adat.elteresek, ...adat.nyugtazott]) {
    t.push({ kulcs: e.kulcs, szin: e.szin, cimke: "Élő", cim: e.cim, href: e.href, also: <>{e.badge}{e.sorok[0] ? ` · ${e.sorok[0]}` : ""}</> });
  }
  for (const x of l.kockazat) {
    t.push({ kulcs: `kock:${x.kocsi}:${x.szoveg}`.slice(0, 200), szin: x.szin, cimke: "Kocsi", cim: x.szoveg, href: `/fuvarozas2/kocsi/${encodeURIComponent(x.kocsi)}`, also: x.sofor });
  }
  if (fuvarozas) {
    for (const h of het?.kimaradt ?? []) {
      t.push({ kulcs: `kimaradt:${h.id}`, szin: "red", cimke: "Nincs a táblán", cim: `#${h.id} ${h.cim}`, href: reszlet(h.id), also: `${h.utvonal} — ${h.ok}` });
    }
    for (const h of het?.helyNelkul ?? []) {
      t.push({ kulcs: `cim:${h.id}`, szin: "amber", cimke: "Hibás cím", cim: h.cim, href: reszlet(h.id), also: `${h.utvonal} · javítsd a címet a megbízáson` });
    }
    // Számlázandó: bér fuvar, lerakva, számla nélkül. A lerakás óta eltelt idő adja a színt (a pecsét küszöbei).
    for (const j of jegyek) {
      const s = j.sor;
      const le = j.pecsetek.find((p) => p.kulcs === "lerakas");
      const sz = j.pecsetek.find((p) => p.kulcs === "szamla");
      if (s.jelleg !== "ber" || !le?.nap || !sz || sz.nap || s.szamla_szam) continue;
      t.push({
        kulcs: `szamla:${s.id}`, szin: sz.keso === "piros" ? "red" : "amber", cimke: "Számlázandó",
        cim: `${s.partner_nev ?? "(nincs megbízó)"}${s.hivatkozas ? ` · ${s.hivatkozas}` : ""}`, href: reszlet(s.id),
        also: <>{varosNev(s.felrako ?? "") || "?"} → {varosNev(s.lerako ?? "") || "?"} · lerakva {hoNap(le.nap)}{s.fuvardij != null ? ` · ${new Intl.NumberFormat("hu-HU").format(Math.round(Number(s.fuvardij)))} ${s.fuvardij_penznem || "Ft"}` : " · nincs díj"}</>,
        gombok: <SzamlazasiSegedGomb megbizasId={s.id} />,
      });
    }
    for (const s of l.hatarido) {
      const m = s.magaban?.minosites ?? null;
      const jo = s.legjobb;
      t.push({
        kulcs: `bejovo:${s.id}`, szin: "amber", cimke: "Bejövő megbízás",
        cim: `${s.partner ?? "(nincs megbízó)"}${s.hivatkozas ? ` · ${s.hivatkozas}` : ""}`, href: `/fuvarozas2/tervezes?m=${s.id}`,
        also: (
          <>
            {varosNev(s.felrako ?? "") || "?"} → {varosNev(s.lerako ?? "") || "?"} · {napNevHosszu(s.felrakasNap).toLowerCase()} {hoNap(s.felrakasNap)}
            {s.fuvardij ? ` · ${new Intl.NumberFormat("hu-HU").format(Math.round(s.fuvardij))} ${s.penznem}` : " · nincs díj"}
            {m ? <span className={cn("font-semibold", MINOSITES[m])}> · magában {MINOSITES_NEV[m]}</span> : null}
          </>
        ),
        gombok: (
          <>
            {szerk ? <BejovoGombok id={s.id} allapot={s.allapot} kocsiKod={jo?.kod ?? null} cimke={jo ? `${jo.sofor} ${napNevHosszu(s.felrakasNap).toLowerCase()}` : ""} /> : null}
            <Link href={`/fuvarozas2/tervezes?m=${s.id}`} className={MASODLAGOS_GOMB}>Ajánlat</Link>
          </>
        ),
      });
    }
  }
  for (const s of l.kocsiraVar) {
    t.push({
      kulcs: `kocsira:${s.id}`, szin: "amber", cimke: "Kocsira vár", cim: s.partner, href: reszlet(s.id),
      also: <>{s.utvonal}{s.nap ? ` · ${relNap(s.nap, adat.ma)}` : ""}</>,
      gombok: fuvarozas && szerk ? <Link href={reszlet(s.id)} className={FO_GOMB}>Kocsira adom</Link> : null,
    });
  }
  for (const e of l.javaslat) {
    const j = e.legjobb;
    const hatar = e.legkesobb ? (e.legkesobb < adat.ma ? `lejárt ${hoNap(e.legkesobb)}` : `határidő ${hoNap(e.legkesobb)}`) : "bármikor";
    t.push({
      kulcs: `elvinni:${e.id}`, szin: e.surgosseg === "piros" ? "red" : "amber", cimke: "Elvinni való",
      cim: `${j?.utbaEso ? "★ " : ""}${e.utvonal}`, href: `/fuvarozas2/megbizasok?elvinni=${e.id}`,
      also: <>{j ? `${j.cimke.split(" (")[0]}${j.utan ? ` · ${j.utan} után` : ""} · ${hoNap(j.nap)} · +${j.km} km · ` : ""}{hatar}</>,
      gombok: szerk && j ? <KocsiraGomb id={e.id} jarmuKod={j.jarmuKod} nap={j.nap} cimke={j.cimke.split(" (")[0]} /> : null,
    });
  }

  // „Láttam”: a ma nyugtázott tétel kimarad, amíg nem lesz súlyosabb (sárgán nyugtázott → piros).
  const nyugta = new Map(adat.nyugtak.map((n) => [n.kulcs, n]));
  const lattam = (x: Varo) => { const n = nyugta.get(x.kulcs); return !!n && !(n.szin === "amber" && x.szin === "red"); };
  const var_ = t.filter((x) => !lattam(x)).sort((a, b) => Number(b.szin === "red") - Number(a.szin === "red"));
  const latott = t.filter(lattam);

  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-card p-3 shadow-[var(--shadow-card)]" aria-label="Rám vár">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-[15px] font-bold">Rám vár</h2>
        <span className={cn("text-[13px] tabular-nums", MEDDO)}>{var_.length}</span>
        {var_.length === 0 ? <span className={cn("text-[13px]", MEDDO)}>— most nincs teendő.</span> : null}
      </div>
      {var_.length ? (
        <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(270px,1fr))]">
          {var_.map((x) => (
            <div key={x.kulcs} className={cn("flex flex-col gap-1 rounded-xl bg-white p-2.5 ring-1", x.szin === "red" ? "ring-2 ring-[var(--f2-red)]" : "ring-foreground/15")}>
              <div className="flex items-center justify-between gap-2">
                <span className={cn("rounded px-1.5 py-px text-[11px] font-bold tracking-wide text-white", x.szin === "red" ? "bg-[var(--f2-red)]" : "bg-[var(--f2-amb)]")}>{x.cimke.toUpperCase()}</span>
                {adat.nyugtazhat ? <NyugtaGomb kulcs={x.kulcs} szin={x.szin} cimke="Láttam" /> : null}
              </div>
              {x.href ? <Link href={x.href} className="truncate text-sm font-semibold hover:underline" title={x.cim}>{x.cim}</Link> : <div className="truncate text-sm font-semibold">{x.cim}</div>}
              {x.also ? <div className={cn("text-[13px]", MEDDO)}>{x.also}</div> : null}
              {x.gombok ? <div className="flex flex-wrap items-center gap-2 pt-0.5">{x.gombok}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
      {latott.length ? (
        <details className="px-1">
          <summary className={cn("cursor-pointer text-[13px]", MEDDO)}>{latott.length} tételt ma már láttál</summary>
          <div className="mt-1.5 flex flex-col gap-1">
            {latott.map((x) => {
              const n = nyugta.get(x.kulcs);
              return (
                <div key={x.kulcs} className={cn("flex items-baseline gap-2 text-xs", MEDDO)}>
                  <span className="shrink-0 font-semibold">{x.cimke}</span>
                  <span className="min-w-0 flex-1 truncate">{x.cim}</span>
                  <span className="shrink-0">{n?.nyugtazta ?? "—"} · {n?.mikor}</span>
                  {adat.nyugtazhat ? <VisszavonGomb kulcs={x.kulcs} /> : null}
                </div>
              );
            })}
          </div>
        </details>
      ) : null}
    </section>
  );
}

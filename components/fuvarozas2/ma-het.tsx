import Link from "next/link";
import type { CSSProperties } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Elteres, MaKocsi, MaVaszon, TukorAllas, TukorSor } from "@/lib/fuvarozas2/ma-vaszon";
import type { TervezesHet } from "@/lib/fuvarozas2/tervezes-het";
import type { NapCella, Res } from "@/lib/fuvarozas2/tervezes-het-alap";
import type { FuvarEredmeny, NapMerleg } from "@/lib/fuvarozas2/heti-utemterv-alap";
import type { KihasznaltsagSor } from "@/lib/fuvarozas2/kihasznaltsag";
import type { KocsiSav } from "@/lib/fuvarozas2/kocsi-sav-alap";
import { bejegyzesFuvarId, bejegyzesIdo, tipusNev, TAVOLLET_NEV, type Bejegyzes, type TavolletTipus } from "@/lib/fuvarozas2/bejegyzes-alap";
import { Dij, PecsetSor } from "@/components/fuvarozas2/kocsi-sinek";
import type { Jegy } from "@/lib/fuvarozas2/kocsi-sinek";
import { ledolgozosSzombat, munkaszunetiNap } from "@/lib/jelenlet/shared";
import { kocsiSzin } from "@/lib/fuvarozas2/kocsi-szin";
import { tachoCsik } from "@/lib/fuvarozas2/ma-kartya-alap";
import {
  allapotPirula, csuszikNap, csuszoFuvarok, fejlecIdo, ftSzoveg, fuvarCsoportok, gpsGond, kocsiBajban, kocsiElteresei, lezartCsoport, lezartOsszegzes,
  KEVES_TACHO_PERC, megjelenitettNapok, napNevHosszu, napSzakaszCim, nemNulla, oraPerc,
  type Pirula,
} from "@/lib/fuvarozas2/ma-het-alap";
import { fuvarJel } from "@/lib/fuvarozas2/tervezes-het-alap";
import { pihenoNapE } from "@/lib/fuvarozas2/ma-het";
import { hetLink } from "@/components/fuvarozas2/tervezes-het";
import { BejegyzesFelvitel, BejegyzesTorles } from "@/components/fuvarozas2/het-bejegyzes";
import { BejegyzesIkon } from "@/components/fuvarozas2/bejegyzes-ikon";
import { AllasRogzitesGomb } from "@/components/fuvarozas2/allas-rogzites";
import { ForrasJel } from "@/components/fuvarozas2/forras-jel";
import { SebessegOra } from "@/components/fuvarozas2/sebesseg-ora";

// Fuvarozás · Ma + hét egy lapon (redesign 5, U2c terv). A kocsi-oszlop fehér
// élő fejlécét a Ma-vászon (getMaVaszon), a szürke napok-listáját a
// getTervezesHet adja; a mai blokk megállói a Ma-vászon TERV/TÉNY soraiból
// jönnek. Új adatot nem számol. Szerver-komponens; 768 px alatt a régi mobil
// nézet marad (app/fuvarozas2/page.tsx).

const MEDDO = "text-[#6E6E73]";
const ALAP = "/fuvarozas2";

const reszlet = (id: string) => `/fuvarozas2/megbizasok?reszlet=${id}`;
const kocsiLapHref = (kod: string) => `/fuvarozas2/kocsi/${encodeURIComponent(kod)}`;
const hhmm = (t: string) => t.slice(11, 16);
/** A becsült érkezés napja szóval: „ma”, „holnap”, különben a nap neve („péntek”). `t`: helyi „YYYY-MM-DDTHH:MM”. */
function napSzo(t: string, ma?: string): string {
  const nap = t.slice(0, 10);
  if (ma && nap === ma) return "ma";
  const d = new Date(`${nap}T12:00:00Z`);
  if (ma && new Date(`${ma}T12:00:00Z`).getTime() + 86_400_000 === d.getTime()) return "holnap";
  return d.toLocaleDateString("hu-HU", { weekday: "long", timeZone: "UTC" });
}
const km = (x: number) => Math.round(x).toLocaleString("hu-HU");
const ezer = (x: number) => `${Math.round(x / 1000).toLocaleString("hu-HU")} e`;

const szinValtozok = (szin: string | null | undefined): CSSProperties => {
  const s = kocsiSzin(szin);
  return { "--kc": s.c, "--kl": s.l, "--kd": s.d } as CSSProperties;
};

const SZIN_ERTEK: Record<string, string> = {
  normal: "text-foreground",
  mint: "text-foreground",
  amber: "text-[var(--f2-amb)]",
  red: "text-[var(--f2-red)]",
};

const PONT_SZIN: Record<Pirula["szin"], string> = {
  kek: "text-primary",
  piros: "text-[var(--f2-red)]",
  narancs: "text-[var(--f2-amb)]",
  szurke: "text-[#6E6E73]",
};

/** Nem munkanap-e (hétvége / munkaszüneti nap, ledolgozós szombat nélkül). */
function nemMunkanap(iso: string): boolean {
  if (ledolgozosSzombat(iso)) return false;
  if (munkaszunetiNap(iso)) return true;
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

type HetKocsi = TervezesHet["kocsik"][number];

// ───────────────────────── Iroda-sor ─────────────────────────

export function IrodaSor({ adat }: { adat: MaVaszon }) {
  // 2026-12-03: a posta, a fotó/papír és a kintlévőség nem ennek a lapnak a dolga (a Megbízások / Számlák lapon van).
  const NEM_IDE = new Set(["uton", "elteres", "papir", "foto", "kintlevoseg", "szamlazando"]); // a számlázandó a „Rám vár” sávban van
  const csempek = adat.csempek.filter((c) => !NEM_IDE.has(c.kulcs) && nemNulla(c.ertek));
  const holnap = adat.holnapDoboz.filter((h) => nemNulla(h.ertek));
  if (!csempek.length && !holnap.length) return null;
  const oszt = "inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] shadow-[var(--shadow-card)]";
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Iroda">
      <span className="mr-1 text-sm font-semibold">Iroda</span>
      {csempek.map((c) => {
        const belso = (
          <>
            <span className={MEDDO}>{c.cimke}</span>
            <b className={cn("tabular-nums", SZIN_ERTEK[c.szin])}>{c.ertek}</b>
            {c.also ? <span className={MEDDO}>· {c.also}</span> : null}
          </>
        );
        return c.href
          ? <Link key={c.kulcs} href={c.href} className={cn(oszt, "hover:bg-muted")}>{belso}</Link>
          : <span key={c.kulcs} className={oszt}>{belso}</span>;
      })}
      {holnap.map((h) => (
        <span key={h.cimke} className={oszt}>
          <span className={MEDDO}>{h.cimke}</span>
          <b className={cn("tabular-nums", SZIN_ERTEK[h.szin])}>{h.ertek}</b>
        </span>
      ))}
    </div>
  );
}

// ───────────────────────── Fejléc-sor jobb oldala ─────────────────────────

export function FejlecJobb({ adat, het, szerkeszthet }: { adat: MaVaszon; het: TervezesHet | null; szerkeszthet: boolean }) {
  const lapozo = "inline-flex h-8 items-center rounded-lg px-3 text-sm font-semibold ring-1 ring-foreground/20 hover:bg-muted";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className={cn("text-sm", MEDDO)}>{fejlecIdo(adat.ma, adat.frissitve)}</span>
      {het ? (
        <>
          <nav className="flex items-center gap-1" aria-label="Napok">
            <Link href={hetLink(het.elozoHet, undefined, ALAP)} className={lapozo} aria-label="Előző napok">‹</Link>
            <Link href={ALAP} className={cn(lapozo, !het.ezAHet && "text-primary")} aria-current={het.ezAHet ? "date" : undefined}>Ma</Link>
            <Link href={hetLink(het.kovetkezoHet, undefined, ALAP)} className={lapozo} aria-label="Következő napok">›</Link>
          </nav>
          <BejegyzesFelvitel
            kocsik={het.kocsik.map((x) => ({ kod: x.kod, sofor: x.sofor, szin: x.szin ?? null }))}
            nap={het.napok.find((n) => n >= het.ma) ?? het.ma}
            mod="gomb"
            szerk={szerkeszthet}
          />
        </>
      ) : null}
    </div>
  );
}

// ───────────────────────── Figyelmeztetések (kimaradt fuvar, ismeretlen hely) ─────────────────────────

// ───────────────────────── A mai blokk (TERV · TÉNY) ─────────────────────────

function AllasSor({ a, varos }: { a: TukorAllas; varos: string | null }) {
  return (
    <div className="rounded-lg bg-[var(--f2-amb-l)] px-2 py-1 text-xs leading-snug text-[var(--f2-amb)]">
      <b>{a.folyamatban ? `áll ${a.tol} óta (${a.percek} p)` : `állt ${a.percek} p · ${a.tol}–${a.ig}`}</b>
      {a.cim ? <div className="truncate">GPS: {a.cim}</div> : null}
      {varos ? (
        <div>
          a cím nincs rögzítve
          {a.rogzites ? <> · <AllasRogzitesGomb {...a.rogzites} varos={varos} /></> : null}
        </div>
      ) : <div>nem tervezett állás</div>}
    </div>
  );
}

/** Egy megálló egy sorban: FEL/LE · város · TERV → TÉNY. Állás-sor és kontakt csak az aktuális megállónál. */
function MegalloSor({ r, becsult, ma }: { r: Extract<TukorSor, { tipus: "megallo" }>; becsult?: string; ma?: string }) {
  // A megbízás szerinti nap/ablak (terv) MELLETT a becsült odaérés is látszik — akkor is, ha a megálló csak
  // másnapra szól: ha a kocsi már ma odaér, oda lehet telefonálni, lerakhat-e előbb (Zoltán, 2026-12-03).
  const odaer = becsult && !r.teny && r.allapot !== "kesz" ? becsult : null;
  const odaerMa = !!odaer && !!ma && odaer.slice(0, 10) === ma;
  const kiemelt = r.allapot === "most" || r.allapot === "kovetkezo" || odaerMa;
  const kesik = r.kiemelt === "kesik" || r.elteres?.startsWith("késik");
  const tenySzin = r.allapot === "kesz" ? "text-[var(--f2-mint)]" : kesik || r.kiemelt === "varakozik" ? "text-[var(--f2-red)]" : "text-foreground";
  const eltSzoveg = r.elteres && r.elteres !== "ablakban" ? r.elteres : null;
  return (
    <div className={cn("flex flex-col gap-0.5", r.allapot === "hatra" && "opacity-80")}>
      <Link href={reszlet(r.fuvarId)} className="flex items-baseline gap-2 hover:underline">
        <span className={cn("w-7 shrink-0 text-xs font-bold", MEDDO)}>{r.felLe === "felrako" ? "FEL" : "LE"}</span>
        <span className={cn("min-w-0 flex-1 truncate text-sm", kiemelt ? "font-bold" : "font-semibold")}>{r.varos}</span>
        <span className="flex shrink-0 items-baseline gap-1 text-[13px] tabular-nums">
          <span className={MEDDO}>{r.terv ?? "—"}</span>
          {r.teny ? (
            <>
              <span className={MEDDO} aria-hidden>→</span>
              <span className={tenySzin}>{r.teny}{r.allapot === "kesz" ? " ✓" : ""}</span>
            </>
          ) : null}
          {odaer ? (
            <>
              <span className={MEDDO} aria-hidden>→</span>
              <span className="font-semibold text-primary" title="Becslés: a kocsi mostani helyéből, a hátralévő megállókból és a vezetési szabályokból">odaér {napSzo(odaer, ma)} ~{hhmm(odaer)}</span>
            </>
          ) : null}
          {eltSzoveg ? <span className={cn("font-semibold", tenySzin)}>{eltSzoveg}</span> : null}
        </span>
      </Link>
      {kiemelt && r.allas ? <div className="pl-9"><AllasSor a={r.allas} varos={r.varos} /></div> : null}
      {kiemelt && (r.ceg || r.telefon) ? (
        <div className="flex flex-wrap gap-x-3 pl-9 text-[13px]">
          {r.ceg ? <span className={cn("truncate", MEDDO)}>{r.ceg}</span> : null}
          {r.telefon ? <a href={`tel:${r.telefon}`} className="font-semibold underline">📞 {[r.kontaktNev, r.telefon].filter(Boolean).join(" · ")}</a> : null}
        </div>
      ) : null}
    </div>
  );
}

function CsoportSorok({ sorok, e, ma }: { sorok: TukorSor[]; e?: FuvarEredmeny; ma?: string }) {
  // A becslő motor a HÁTRALÉVŐ megállókat adja sorrendben: a végükről illesztjük a még nem kész sorokhoz
  // (csak ha a típus is egyezik — különben inkább nem írunk becslést).
  const hatra = sorok.map((r, i) => ({ r, i })).filter((x) => x.r.tipus === "megallo" && x.r.allapot !== "kesz");
  const becsult = new Map<number, string>();
  const em = e?.megallok ?? [];
  for (let k = 1; k <= Math.min(hatra.length, em.length); k++) {
    const sor = hatra[hatra.length - k];
    const m = em[em.length - k];
    if (sor.r.tipus === "megallo" && sor.r.felLe === m.tipus) becsult.set(sor.i, m.erkezes);
  }
  return (
    <>
      {sorok.map((r, i) => r.tipus === "allas"
        ? <AllasSor key={`a${i}`} a={r.allas} varos={null} />
        : r.tipus === "megallo" ? <MegalloSor key={`m${i}`} r={r} becsult={becsult.get(i)} ma={ma} /> : null)}
    </>
  );
}

/** A megbízás id → jegy (pecsétek, díj) — a Megbízások lap adatából, hogy a fuvar a napjában mutassa az életútját. */
export type JegyTerkep = Map<string, Jegy>;

/** BÉR / SAJÁT címke telt színnel: a kettő ránézésre elválik. */
function FajtaCimke({ sajat }: { sajat: boolean }) {
  return <span className={cn("shrink-0 rounded px-1.5 py-px text-xs font-bold tracking-wide text-white", sajat ? "bg-[#1d7a2a]" : "bg-foreground")}>{sajat ? "SAJÁT" : "BÉR"}</span>;
}

function MaMegallok({ sorok, jegyek, eredmeny, ma }: { sorok: TukorSor[]; jegyek?: JegyTerkep; eredmeny?: Map<string, FuvarEredmeny>; ma?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {fuvarCsoportok(sorok).map((cs, i) => {
        const f = cs.fuvar;
        if (!f) return <CsoportSorok key={`g${i}`} sorok={cs.sorok} />;
        if (lezartCsoport(cs)) {
          const o = lezartOsszegzes(cs);
          return (
            <details key={`f${f.fuvarId}`} className="text-[13px] opacity-65 open:opacity-100">
              <summary className="flex cursor-pointer list-none items-baseline gap-1.5 [&::-webkit-details-marker]:hidden">
                <span className="text-[var(--f2-mint)]" aria-hidden>✓</span>
                <span className={cn("text-xs font-bold tracking-wide", MEDDO)}>{f.jelleg === "sajat" ? "SAJÁT" : "BÉR"}</span>
                <Link href={reszlet(f.fuvarId)} className="shrink-0 font-semibold hover:underline">{f.partner}</Link>
                <span className="min-w-0 truncate">· {o.elso} → {o.utolso}{o.lerakva ? ` · lerakva ${o.lerakva}` : ""}</span>
              </summary>
              <div className="mt-1.5 flex flex-col gap-2 border-l-2 border-foreground/10 pl-2">
                <CsoportSorok sorok={cs.sorok} />
              </div>
            </details>
          );
        }
        const j = jegyek?.get(String(f.fuvarId));
        return (
          <div key={`f${f.fuvarId}`} className={cn("flex flex-col gap-2 rounded-xl p-2.5 ring-1 ring-foreground/20", f.jelleg === "sajat" ? "bg-[#e3f1e4] ring-[#1d7a2a]/50" : "bg-white")}>
            <div className="flex items-start justify-between gap-2">
              <Link href={reszlet(f.fuvarId)} className="flex min-w-0 items-baseline gap-1.5 text-sm font-semibold hover:underline">
                <FajtaCimke sajat={f.jelleg === "sajat"} />
                <span className="truncate">{f.partner}</span>
              </Link>
              {j && f.jelleg !== "sajat" ? <span className="shrink-0"><Dij j={j} /></span> : null}
            </div>
            <CsoportSorok sorok={cs.sorok} e={eredmeny?.get(String(f.fuvarId))} ma={ma} />
            {j ? <div className="flex items-center justify-between gap-2"><span className={cn("truncate text-xs", MEDDO)}>#{f.fuvarId}{f.hivatkozas ? ` · ${f.hivatkozas}` : ""}</span><PecsetSor pecsetek={j.pecsetek} /></div> : null}
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────── Bejegyzés / távollét ─────────────────────────

function BejegyzesSor({ b, szerk, e }: { b: Bejegyzes; szerk: boolean; e?: FuvarEredmeny }) {
  const cimke = tipusNev(b.tipus);
  const keses = e?.megallok[0] && (e.legszukebbTartalek ?? 0) < 0 ? -(e.legszukebbTartalek ?? 0) : 0;
  return (
    <div className="flex items-start gap-1.5 rounded-xl bg-white px-3 py-2 text-[13px] shadow-[var(--shadow-card)]" title={b.megjegyzes ?? undefined}>
      <BejegyzesIkon tipus={b.tipus} className="mt-0.5 size-3.5 shrink-0 text-[#6E6E73]" />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{cimke}{b.ismetles === "heti" ? <span className={cn("ml-1 font-normal", MEDDO)} title="hetente ismétlődik">↻</span> : null} <span className="font-normal tabular-nums">{bejegyzesIdo(b)}</span></div>
        {b.hely || b.megjegyzes ? <div className={cn("truncate", MEDDO)}>{b.hely ?? b.megjegyzes}</div> : null}
        {e?.megallok[0] ? (
          <div className={cn("tabular-nums", keses ? "font-semibold text-[var(--f2-red)]" : MEDDO)} title="A becslő szerint (odaút a kocsi előző helyéről)">
            odaér ~{hhmm(e.megallok[0].erkezes)}{e.uresKmElotte > 0 ? ` · ${km(e.uresKmElotte)} km` : ""}{keses ? ` · késik ${keses} p` : ""}
          </div>
        ) : null}
      </div>
      <BejegyzesTorles id={b.id} cimke={cimke} ismetlodo={b.ismetles === "heti"} alkalom={b.alkalom} szerk={szerk} />
    </div>
  );
}

function TavolletBlokk({ t, utkozik }: { t: TavolletTipus; utkozik: boolean }) {
  return (
    <div
      className="flex items-start gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold text-[var(--f2-amb)] ring-1 ring-[var(--f2-amb)]/50"
      style={{ backgroundImage: "repeating-linear-gradient(135deg, var(--f2-amb-l) 0 7px, transparent 7px 14px)" }}
    >
      <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <div>
        <div>{TAVOLLET_NEV[t]} · Jelenlétből · ne tervezz</div>
        {utkozik ? <div className="text-xs text-[var(--f2-red)]">⚠ fuvar van rajta, de a sofőr távol van</div> : null}
      </div>
    </div>
  );
}

// ───────────────────────── Napok-lista (nem mai napok) ─────────────────────────

/** Az Ajánlat lap a kocsi keresési irányaival — a réshez ott lehet fuvart keresni (2026-12-03: az alsó Ajánlatok · Rés panel megszűnt). */
const ajanlatLap = (kocsi: string) => `/fuvarozas2/timocom?kocsi=${encodeURIComponent(kocsi)}`;

function ResKartya({ r }: { r: Res }) {
  return (
    <Link
      href={ajanlatLap(r.kocsi)}
      className="block rounded-xl bg-white px-3 py-2 ring-2 ring-[var(--f2-red)]/50 hover:ring-[var(--f2-red)]"
    >
      <div className="text-sm font-semibold text-[var(--f2-red)]">Rés · {r.hugo ? "" : "≈ "}{km(r.km)} km üres</div>
      <div className={cn("truncate text-[13px]", MEDDO)}>{r.honnan} → {r.haza ? "haza" : r.hova}</div>
    </Link>
  );
}

function FuvarKartya({ f, e, szerep, j }: { f: NapCella["fuvarok"][number]; e?: FuvarEredmeny; szerep: "teljes" | "utolso" | "kozep"; j?: Jegy }) {
  const jel = fuvarJel(f.allapot);
  // A már felrakott fuvarnál (ma-mód) a lánc a lerakóval kezd: ott nincs „fel” (#373, 2026-11-13: „fel 09:21” a lerakó volt).
  const fel = e?.megallok.find((m) => m.tipus === "felrako");
  const le = e ? [...e.megallok].reverse().find((m) => m.tipus === "lerako") : undefined;
  // Egy megbízás EGY dobozt kap (a felrakás napján). A többi napján csak egy sor utal rá (2026-12-03).
  if (szerep !== "teljes") {
    return (
      <Link href={reszlet(f.id)} className={cn("block px-1 text-[13px] hover:underline", MEDDO)}>
        ↑ #{f.id} {f.cim} · {szerep === "utolso"
          ? `lerakás ${f.leVaros} (megbízás szerint)${le ? (le.erkezes.slice(0, 10) < f.leNap ? ` · a kocsi már ${napSzo(le.erkezes)} ~${hhmm(le.erkezes)} odaér` : ` · várható ${hhmm(le.erkezes)}`) : ""}`
          : "úton"}
      </Link>
    );
  }
  const t = e?.legszukebbTartalek ?? null;
  const meta = [
    fel ? `fel ${hhmm(fel.kezdes)}` : null,
    le && le !== fel ? `le ${e?.becsles ? "várható " : ""}${hhmm(le.erkezes)}` : null,
    e ? `${km(e.rakottKm)} km${e.uresKmElotte > 0 ? ` · ${km(e.uresKmElotte)} üres` : ""}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <Link href={reszlet(f.id)} className={cn("block rounded-xl px-3 py-2 shadow-[var(--shadow-card)] ring-1 hover:brightness-[0.98]", f.sajat ? "bg-[#e3f1e4] ring-[#1d7a2a]/50" : "bg-white ring-foreground/20", jel === "kesz" && "opacity-60")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <FajtaCimke sajat={f.sajat} />
          <span className="truncate text-sm font-semibold">{f.cim}</span>
        </div>
        {j && !f.sajat ? <span className="shrink-0"><Dij j={j} /></span> : !j && e?.dijFt != null ? <b className="shrink-0 text-sm tabular-nums">{ftSzoveg(e.dijFt)}</b> : null}
      </div>
      <div className="flex items-baseline gap-2 text-[13px]">
        <span className="min-w-0 truncate">{f.felVaros} → {f.leVaros}</span>
        <span className={cn("shrink-0 text-xs", MEDDO)}>#{f.id}</span>
        {jel === "kesz" ? <span className="shrink-0 text-xs font-semibold text-[var(--f2-mint)]">✓ kész</span> : jel === "uton" ? <span className="shrink-0 text-xs font-semibold text-primary">úton</span> : null}
        {t != null ? (
          <span className={cn("ml-auto shrink-0 text-xs font-semibold tabular-nums", t < 0 ? "text-[var(--f2-red)]" : t < 60 ? "text-[var(--f2-amb)]" : MEDDO)} title={t >= 0 ? `${t} perc tartalék` : `${-t} perc késés`}>
            {t < 0 ? "−" : "+"}{Math.abs(t)} p
          </span>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className={cn("min-w-0 truncate text-xs tabular-nums", MEDDO)}>{meta}</span>
        {j ? <PecsetSor pecsetek={j.pecsetek} /> : null}
      </div>
    </Link>
  );
}

/** Hol végez aznap: a telephelyen (hazaért), a másnapi felrakónál (előreállt), vagy az utolsó megállónál. */
function vegezHol(v: NonNullable<NapMerleg["vegez"]>): string {
  return v.mod === "haza" ? `${v.varos} (hazaér)` : v.mod === "eloreall" ? `${v.varos} (a holnapi felrakónál)` : v.varos;
}

function NapiMerleg({ m }: { m: NapMerleg }) {
  const vanTartalom = m.vegez || m.vezetesPerc > 0 || m.rakottKm > 0 || m.uresKm > 0 || m.napiPihenoTol || m.kamionstop;
  if (!vanTartalom) return null;
  const k = m.kamionstop;
  return (
    <div className={cn("flex flex-col gap-0.5 px-1 text-xs tabular-nums", MEDDO)}>
      {m.napiPihenoTol ? <div>■ napi pihenő ~{hhmm(m.napiPihenoTol)}-tól</div> : null}
      {k ? <div title={k.ok}>■ kamionstop {k.tol.slice(11, 16)} – {k.ig.slice(11, 16)}</div> : null}
      {m.vegez ? <div className="truncate">végez ~{hhmm(m.vegez.ido)} · {vegezHol(m.vegez)}</div> : null}
      <div className="truncate">
        km {km(m.rakottKm)} / {km(m.uresKm)}{m.berFt > 0 ? ` · bér ${ezer(m.berFt)}` : ""} · vezetés {oraPerc(m.vezetesPerc)} / {oraPerc(540)}
      </div>
    </div>
  );
}

function NapSzakasz({ nap, ma }: { nap: string; ma: string }) {
  // Erős nap-fejléc (2026-12-03, C terv): a nap sáv, a megbízás doboz — a kettő nem folyik egybe.
  return (
    <div className="-mx-3 mt-1 bg-[#DFE5EE] px-3 py-1 text-[13px] font-bold text-foreground">
      {napSzakaszCim(nap)}{nap === ma ? " · ma" : ""}
    </div>
  );
}

/** Egy nem mai nap: tömör kártyák, rés, szabad / távollét — a getTervezesHet cellájából. */
function NapTartalom({ kocsi, c, szerk, jegyek }: { kocsi: HetKocsi; c: NapCella; szerk: boolean; jegyek?: JegyTerkep }) {
  const ut = kocsi.utemterv ?? null;
  const eredmeny = new Map((ut?.fuvarok ?? []).map((e) => [e.id, e]));
  const m = ut?.napok.find((x) => x.nap === c.nap);
  const bej = kocsi.bejegyzesek?.[c.nap] ?? [];
  const tav = kocsi.tavollet?.[c.nap] ?? null;
  // A fuvar szerepe a sorban: az első cella, ahol megjelenik = felrakó nap, az utolsó = lerakó nap.
  const elso = new Map<string, string>(), utolso = new Map<string, string>();
  for (const x of kocsi.cellak) for (const f of x.fuvarok) { if (!elso.has(f.id)) elso.set(f.id, x.nap); utolso.set(f.id, x.nap); }
  const szerep = (id: string): "teljes" | "utolso" | "kozep" => (elso.get(id) === c.nap ? "teljes" : utolso.get(id) === c.nap ? "utolso" : "kozep");
  const ures = !c.fuvarok.length && !bej.length && !tav && !c.resek.length;
  return (
    <div className="flex flex-col gap-1.5">
      {tav ? <TavolletBlokk t={tav} utkozik={c.fuvarok.length > 0} /> : null}
      {/* Útvonal-sorrendben: minden üres út közvetlenül az elé a fuvar elé, amelyhez vezet. */}
      {c.resek.filter((r) => !r.haza && !c.fuvarok.some((f) => f.id === r.elott)).map((r) => <ResKartya key={r.kulcs} r={r} />)}
      {c.fuvarok.map((f) => (
        <div key={f.id} className="flex flex-col gap-1.5">
          {c.resek.filter((r) => !r.haza && r.elott === f.id).map((r) => <ResKartya key={r.kulcs} r={r} />)}
          <FuvarKartya f={f} e={eredmeny.get(f.id)} szerep={szerep(f.id)} j={jegyek?.get(f.id)} />
        </div>
      ))}
      {bej.map((b) => <BejegyzesSor key={`${b.id}-${b.alkalom}`} b={b} szerk={szerk} e={eredmeny.get(bejegyzesFuvarId(b))} />)}
      {c.resek.filter((r) => r.haza).map((r) => <ResKartya key={r.kulcs} r={r} />)}
      {ures ? <div className={cn("px-1 text-[13px]", MEDDO)}>{nemMunkanap(c.nap) ? "pihenőnap" : "szabad"}</div> : null}
      {m ? <NapiMerleg m={m} /> : null}
    </div>
  );
}

/** A mai blokk: kék keretes fehér kártya, TERV · TÉNY — a Ma-vászon megállóiból. */
function MaBlokk({ k, kocsi, adat, piheno, szerk, jegyek }: { k: MaKocsi; kocsi: HetKocsi | null; adat: MaVaszon; piheno: boolean; szerk: boolean; jegyek?: JegyTerkep }) {
  const bej = kocsi?.bejegyzesek?.[adat.ma] ?? null;
  const tav = k.tavolletMa ?? null;
  const eredmeny = new Map((kocsi?.utemterv?.fuvarok ?? []).map((e) => [e.id, e]));
  const egeszNapos = (k.bejegyzesekMa ?? []).some((b) => !b.tol);
  // Ha a Ma-vászonnak nincs mai megállója, de a hét cellájában van mai fuvar, az látszik (kártyaként).
  const cella = kocsi?.cellak.find((x) => x.nap === adat.ma);
  const cellaFuvar = k.sorok.length === 0 && cella && cella.fuvarok.length > 0;
  // A korábbi napról csúszó, még nyitott fuvarok már a mai sorokban vannak; itt külön jelölést kapnak.
  const csuszok = csuszoFuvarok(fuvarCsoportok(k.sorok), k.fuvarAdat ?? [], adat.ma);
  return (
    <section className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-[var(--shadow-card)] ring-2 ring-primary" aria-label="Ma">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">Ma · {napNevHosszu(adat.ma).toLowerCase()}</h3>
        <span className={cn("text-xs font-bold tracking-wide", MEDDO)}>TERV · TÉNY</span>
      </div>
      {csuszok.map((c) => (
        <Link key={c.fuvarId} href={reszlet(c.fuvarId)} className="text-[13px] font-semibold text-[var(--f2-amb)] hover:underline">
          csúszik · {csuszikNap(c.eredetiNap)} <span className="font-normal">· {c.partner}</span>
        </Link>
      ))}
      {tav ? <TavolletBlokk t={tav} utkozik={k.sorok.length > 0} /> : null}
      {bej
        ? bej.map((b) => <BejegyzesSor key={`${b.id}-${b.alkalom}`} b={b} szerk={szerk} e={eredmeny.get(bejegyzesFuvarId(b))} />)
        : (k.bejegyzesekMa ?? []).map((b) => (
            <div key={`${b.id}-${b.alkalom}`} className="flex items-center gap-1.5 text-[13px]">
              <BejegyzesIkon tipus={b.tipus} className="size-3.5 shrink-0 text-[#6E6E73]" />
              <b>{tipusNev(b.tipus)}</b> <span className="tabular-nums">{bejegyzesIdo(b)}</span>{b.hely ? <span className={MEDDO}>· {b.hely}</span> : null}
            </div>
          ))}
      {k.sorok.length > 0 ? (
        <MaMegallok sorok={k.sorok} jegyek={jegyek} eredmeny={eredmeny} ma={adat.ma} />
      ) : cellaFuvar ? (
        <div className="flex flex-col gap-1.5">
          {cella.fuvarok.map((f) => <FuvarKartya key={f.id} f={f} e={eredmeny.get(f.id)} szerep="teljes" j={jegyek?.get(f.id)} />)}
        </div>
      ) : piheno ? (
        <div className={cn("text-[13px]", MEDDO)}>Pihenőnap (hétvége / ünnep)</div>
      ) : tav || egeszNapos ? null : (
        <div className={cn("text-[13px]", MEDDO)}>Ma nincs fuvar</div>
      )}
      {kocsi && cella ? cella.resek.map((r) => <ResKartya key={r.kulcs} r={r} />) : null}
    </section>
  );
}

// ───────────────────────── Kocsi-oszlop ─────────────────────────

function HetSor({ s }: { s: KihasznaltsagSor | null | undefined }) {
  if (!s) return null;
  const reszek = [
    s.berBevetelFt > 0 ? ftSzoveg(s.berBevetelFt) : null,
    s.uresKm > 0 ? `üres ${km(s.uresKm)} km` : null,
    s.fizetosNapok > 0 ? `${s.fizetosNapok} nap fizetős` : null,
  ].filter(Boolean);
  if (!reszek.length) return null;
  // A naptári hét (H–V) számai — nem a fölötte lévő gördülő napoké.
  return <div className="text-[13px] font-semibold tabular-nums" title="Naptári hét, hétfőtől vasárnapig">Ez a hét (H–V): {reszek.join(" · ")}</div>;
}

export function MaHetKocsi({ k, adat, het, sav, hetSor, szerk, jegyek }: {
  k: MaKocsi;
  adat: MaVaszon;
  het: TervezesHet | null;
  sav: KocsiSav | null;
  hetSor: KihasznaltsagSor | null | undefined;
  szerk: boolean;
  jegyek?: JegyTerkep;
}) {
  const kod = k.kod ?? k.cimke;
  const kocsi = het?.kocsik.find((x) => x.kod === kod) ?? null;
  const elteresek: Elteres[] = kocsiElteresei(adat.elteresek, k.kod);
  const bajban = kocsiBajban(k, elteresek);
  const pirula = allapotPirula(k, elteresek);
  const gps = gpsGond(k);
  const csik = tachoCsik(k.tachoNapiHatraPerc);
  const piheno = adat.maPihenonap ?? pihenoNapE(adat.ma);
  const jelzesek = k.jelzesek ?? [];
  // „Üresen indul”: a ma és a következő munkanap üres útjai — csak a mai ablakban értelmes.
  const heti = adat.kihasznaltsag?.kocsik.find((x) => x.kod === kod)?.het ?? hetSor;
  const l100 = k.fogyasztas?.l100 ?? null;
  const hetiTacho = k.hetiSor?.split(" · ").find((x) => x.startsWith("hét"));

  const napok = het && kocsi ? megjelenitettNapok(het.napok, adat.ma, het.ezAHet) : null;
  const cellak = new Map((kocsi?.cellak ?? []).map((c) => [c.nap, c]));
  // „Végez várhatóan”: a mai nap zárása a becslő motorból (előreállás / hazaérkezés / napi pihenő).
  const maMerleg = kocsi?.utemterv?.napok.find((x) => x.nap === adat.ma) ?? null;
  // A becslés azzal számol, hogy a kocsi a későbbi napra szóló megállónál is rakodhat, amint odaér — ez nem biztos.
  const maKoraiRakodas = (kocsi?.utemterv?.fuvarok ?? []).some((f) => f.megallok.some((m) => m.nap != null && m.erkezes.slice(0, 10) === adat.ma && m.nap > adat.ma));

  return (
    <article
      className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-card)] xl:h-full", bajban && "ring-2 ring-[var(--f2-red)]")}
      style={szinValtozok(k.szin)}
      aria-label={k.sofor ?? k.cimke}
    >
      <div className="h-[3px] shrink-0 bg-[var(--kc)]" aria-hidden />
      <header className="flex shrink-0 items-center gap-3 bg-white px-3 py-2.5">
        <SebessegOra sebesseg={k.sebesseg} meret={58} />
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <div className="flex items-baseline justify-between gap-2">
            {k.kod ? (
              <Link href={kocsiLapHref(k.kod)} className="min-w-0 truncate text-[17px] font-bold hover:underline" title={k.cimke}>{k.kod}</Link>
            ) : <span className="min-w-0 truncate text-[17px] font-bold">{k.cimke}</span>}
            <span className="flex shrink-0 items-baseline gap-1 tabular-nums" title="ma megtett">
              <span className="text-2xl font-bold leading-none tracking-[-0.02em]">{k.napiKm != null ? k.napiKm.toLocaleString("hu-HU") : "—"}</span>
              {k.napiKm != null ? <span className={cn("text-xs", MEDDO)}>km</span> : null}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            {pirula ? (
              <span className="flex min-w-0 items-baseline gap-1 font-semibold">
                <span className={cn("shrink-0", PONT_SZIN[pirula.szin])} aria-hidden>●</span>
                <span className="truncate">{pirula.szoveg}{pirula.felkialto ? " !" : ""}{k.allapot?.hely ? ` · ${k.allapot.hely}` : ""}</span>
              </span>
            ) : k.allapot?.hely ? <span className="min-w-0 truncate">{k.allapot.hely}</span> : <span />}
            <span className="flex shrink-0 items-baseline gap-2 text-xs">
              {gps ? <span className="text-[var(--f2-amb)]">{gps}</span> : null}
              {l100 != null ? (
                <span className={cn("tabular-nums", MEDDO)} title="átlag l/100 az utolsó 7 napból">{l100.toLocaleString("hu-HU")} l/100</span>
              ) : null}
            </span>
          </div>
          <div className={cn("flex items-center gap-2 text-xs", MEDDO)}>
            {csik != null ? (
              <>
                <span className="flex shrink-0 items-center gap-1 tabular-nums" title={[hetiTacho, k.tacho?.reszletek].filter(Boolean).join("\n") || undefined}>
                  Vezethet még <b className={cn("text-[15px] leading-none", (k.tachoNapiHatraPerc ?? 999) < KEVES_TACHO_PERC ? "text-[var(--f2-red)]" : "text-foreground")}>{oraPerc(k.tachoNapiHatraPerc ?? 0)}</b>
                  {k.vezetesForras === "tacho" ? <ForrasJel forras="teny" cimke="tachó" title={`Ecofleet tachográf-adat${k.tacho?.reszletek ? `\n${k.tacho.reszletek}` : ""}`} /> : null}
                </span>
                <span className="h-1 min-w-0 flex-1 rounded-full bg-foreground/10" role="meter" aria-label="Napi vezetési idő hátra" aria-valuemin={0} aria-valuemax={100} aria-valuenow={csik}>
                  <span className={cn("block h-1 rounded-full", bajban && (k.tachoNapiHatraPerc ?? 999) < KEVES_TACHO_PERC ? "bg-[var(--f2-red)]" : "bg-[var(--kc)]")} style={{ width: `${csik}%` }} />
                </span>
              </>
            ) : k.vezetesSor ? (
              <span className="min-w-0 flex-1 truncate" title={k.tacho?.reszletek}>
                {k.vezetesSor}{k.hetiSor ? ` · ${k.hetiSor}` : ""}{" "}
                <ForrasJel forras="becsles" cimke="GPS-becslés" title="GPS-ből számolt becslés, nem tachográf" />
              </span>
            ) : <span className="flex-1" />}
            <span className="max-w-[45%] shrink-0 truncate">{k.sofor ?? "nincs sofőr"}</span>
          </div>
          {maMerleg?.vegez || maMerleg?.napiPihenoTol ? (
            <div className={cn("truncate text-xs tabular-nums", MEDDO)} title="Becslés: a hátralévő megállók, a vezetési szabályok és a napzárás szabálya szerint (másnapi felrakó megközelítése, különben haza)">
              Végez várhatóan:{" "}
              {maMerleg.vegez
                ? <><b className="text-foreground">~{hhmm(maMerleg.vegez.ido)}</b> · {vegezHol(maMerleg.vegez)}{maKoraiRakodas ? " — ha ma lerakhat" : ""}</>
                : <>napi pihenő <b className="text-foreground">~{hhmm(maMerleg.napiPihenoTol!)}</b>-tól</>}
            </div>
          ) : null}
          {k.maKezdett || k.tachoMuszakVege ? (
            <div className={cn("flex flex-wrap gap-x-3 text-xs tabular-nums", MEDDO)}>
              {k.maKezdett ? <span title="GPS: a mai első indulás">Kezdett: <b className="text-foreground">{k.maKezdett}</b></span> : null}
              {k.tachoMuszakVege ? <span title="A tachográf szerint eddig tart a mai műszak (adat időpontja + műszakból hátralévő idő)">Végez legkésőbb: <b className="text-foreground">{k.tachoMuszakVege}</b></span> : null}
            </div>
          ) : null}
        </div>
      </header>

      {jelzesek.length ? (
        <div className="flex shrink-0 flex-col" role="status" aria-label="Figyelmeztetések">
          {jelzesek.map((j, i) => (
            <div key={i} className={cn("px-3 py-1 text-[13px] font-semibold", j.szin === "red" ? "bg-[var(--f2-red-l)] text-[var(--f2-red)]" : "bg-[var(--f2-amb-l)] text-[var(--f2-amb)]")}>
              <span aria-hidden>⚠ </span>{j.szoveg}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto bg-[#F5F5F7] p-3">
        {napok ? (
          napok.map((nap) => {
            const c = cellak.get(nap);
            return (
              <div key={nap} className={cn("flex flex-col gap-1.5", nap < adat.ma && "opacity-55")}>
                {nap !== adat.ma ? <NapSzakasz nap={nap} ma={adat.ma} /> : null}
                {nap === adat.ma
                  ? <MaBlokk k={k} kocsi={kocsi} adat={adat} piheno={piheno} szerk={szerk} jegyek={jegyek} />
                  : c && het && kocsi ? <NapTartalom kocsi={kocsi} c={c} szerk={szerk} jegyek={jegyek} /> : null}
              </div>
            );
          })
        ) : (
          <>
            <MaBlokk k={k} kocsi={null} adat={adat} piheno={piheno} szerk={szerk} jegyek={jegyek} />
            <NapSzakasz nap={adat.holnap} ma={adat.ma} />
            <div className="flex flex-col gap-1.5">
              {k.tavolletHolnap ? <TavolletBlokk t={k.tavolletHolnap} utkozik={k.holnap.length > 0} /> : null}
              {(k.bejegyzesekHolnap ?? []).map((b) => (
                <div key={`${b.id}-${b.alkalom}`} className="flex items-center gap-1.5 text-[13px]">
                  <BejegyzesIkon tipus={b.tipus} className="size-3.5 shrink-0 text-[#6E6E73]" />
                  <b>{tipusNev(b.tipus)}</b> <span className="tabular-nums">{bejegyzesIdo(b)}</span>{b.hely ? <span className={MEDDO}>· {b.hely}</span> : null}
                </div>
              ))}
              {k.holnap.map((b) => (
                <Link key={b.id} href={reszlet(b.id)} className="block rounded-xl bg-white px-3 py-2 shadow-[var(--shadow-card)] hover:bg-muted/40">
                  <div className={cn("text-xs font-bold tracking-wide", MEDDO)}>{b.jelleg === "sajat" ? "SAJÁT" : "BÉR"}{b.hivatkozas ? ` · ${b.hivatkozas}` : ""}</div>
                  <div className="truncate text-sm font-semibold">{b.partner}</div>
                  <div className={cn("truncate text-[13px]", MEDDO)}>{b.utvonal}</div>
                </Link>
              ))}
              {!k.holnap.length && !k.tavolletHolnap ? (
                <div className={cn("px-1 text-[13px]", MEDDO)}>{k.holnapFolytatodik ? "A mai fuvar folytatódik." : "Nincs fuvar"}</div>
              ) : null}
            </div>
          </>
        )}
      </div>

      <footer className="flex shrink-0 flex-col gap-1 border-t border-foreground/10 bg-white px-4 py-2.5">
        <HetSor s={heti} />
        {sav?.szabad ? (
          <div className={cn("text-xs", MEDDO)}>
            Szabad: <b className="text-foreground">{sav.szabad.cimke}</b>
            {sav.szabad.honnan ? ` (${sav.szabad.honnan}${sav.szabad.km != null ? ` → ${km(sav.szabad.km)} km üres` : ""})` : ""}
            {" · "}
            <Link
              href={k.kod ? ajanlatLap(k.kod) : "/fuvarozas2/timocom"}
              className="font-semibold text-foreground underline"
            >
              ajánlat
            </Link>
          </div>
        ) : null}
      </footer>
    </article>
  );
}

/** Még nem dolgozó kocsi (nincs rendszáma, vagy van, de se GPS-e, se fuvara): keskeny, szaggatott oszlop — a hely megvan a 4 kocsinak, de nem kér figyelmet. */
export function VaroKocsi({ k }: { k: MaKocsi }) {
  return (
    <article className={cn("flex flex-col gap-1 rounded-2xl border border-dashed border-foreground/25 px-3 py-3 text-[13px]", MEDDO)} aria-label={k.cimke}>
      <b className="text-[15px] text-foreground/70">{k.cimke}</b>
      <span>{k.helykitolto ?? "még nem dolgozik"}</span>
    </article>
  );
}

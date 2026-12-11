import { rakottMegallokbol } from "@/lib/fuvarozas2/kocsi-kartya-ecofleet";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Lock } from "lucide-react";
import { OSZLOP_SZIN } from "@/lib/fuvarozas2/kocsi-szinek";
import { varosNev } from "@/lib/fuvarozas/varos";
import { cn } from "@/lib/utils";
import type { Elteres, MaKocsi, MaVaszon, TukorAllas, TukorSor } from "@/lib/fuvarozas2/ma-vaszon";
import type { TervezesHet } from "@/lib/fuvarozas2/tervezes-het";
import type { NapCella, Res } from "@/lib/fuvarozas2/tervezes-het-alap";
import type { FuvarEredmeny, NapMerleg } from "@/lib/fuvarozas2/heti-utemterv-alap";
import type { KihasznaltsagSor } from "@/lib/fuvarozas2/kihasznaltsag";
import type { KocsiSav } from "@/lib/fuvarozas2/kocsi-sav-alap";
import { bejegyzesFuvarId, bejegyzesIdo, tipusNev, TAVOLLET_NEV, type Bejegyzes, type TavolletTipus } from "@/lib/fuvarozas2/bejegyzes-alap";
import st from "@/components/fuvarozas2/ma-het.module.css";
import { PecsetSor, RovidDij, fejsavNev } from "@/components/fuvarozas2/kocsi-sinek";
import type { Jegy } from "@/lib/fuvarozas2/kocsi-sinek";
import { ledolgozosSzombat, munkaszunetiNap } from "@/lib/jelenlet/shared";
import { tachoCsik } from "@/lib/fuvarozas2/ma-kartya-alap";
import {
  allapotPirula, csuszikNap, csuszoFuvarok, fejlecIdo, ftSzoveg, fuvarCsoportok, gpsGond, kocsiBajban, kocsiElteresei, lezartCsoport, lezartOsszegzes,
  KEVES_TACHO_PERC, megjelenitettNapok, napSzakaszCim, oraPerc,
  } from "@/lib/fuvarozas2/ma-het-alap";
import { fuvarJel } from "@/lib/fuvarozas2/tervezes-het-alap";
import { pihenoNapE } from "@/lib/fuvarozas2/ma-het";
import { hetLink } from "@/components/fuvarozas2/tervezes-het";
import { BejegyzesFelvitel, BejegyzesTorles } from "@/components/fuvarozas2/het-bejegyzes";
import { BejegyzesIkon } from "@/components/fuvarozas2/bejegyzes-ikon";
import { AllasRogzitesGomb } from "@/components/fuvarozas2/allas-rogzites";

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




/** Nem munkanap-e (hétvége / munkaszüneti nap, ledolgozós szombat nélkül). */
function nemMunkanap(iso: string): boolean {
  if (ledolgozosSzombat(iso)) return false;
  if (munkaszunetiNap(iso)) return true;
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

type HetKocsi = TervezesHet["kocsik"][number];

// ───────────────────────── Iroda-sor ─────────────────────────


// ───────────────────────── Fejléc-sor jobb oldala ─────────────────────────

export function FejlecJobb({ adat, het, szerkeszthet }: { adat: MaVaszon; het: TervezesHet | null; szerkeszthet: boolean }) {
  const lapozo = "inline-flex h-8 items-center rounded-lg bg-white px-2.5 text-sm font-semibold ring-1 ring-foreground/20 hover:bg-muted";
  return (
    <>
      <span className={cn("mr-1 text-[13px] tabular-nums", MEDDO)} title={fejlecIdo(adat.ma, adat.frissitve)}>{adat.frissitve}</span>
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
      {szerkeszthet ? (
        <Link href="/fuvarozas2/megbizasok?uj=1" className="inline-flex h-8 items-center whitespace-nowrap rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground shadow-[var(--glow-primary)] [background-image:var(--grad-primary)] hover:brightness-110">
          ＋ Saját fuvar
        </Link>
      ) : null}
    </>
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
function MegalloSor({ r, becsult, maOdaerhet, ma }: { r: Extract<TukorSor, { tipus: "megallo" }>; becsult?: string; /** Későbbi napra szóló megállónál: aznap még odaérne (vezetési időn belül) — telefonálni, átveszik-e. */ maOdaerhet?: string; ma?: string }) {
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
              <span className="font-semibold text-primary" title="Becsült odaérés: a kocsi mostani helyéből, a hátralévő megállókból és a vezetési szabályokból">{napSzo(odaer, ma)} ~{hhmm(odaer)}</span>
            </>
          ) : null}
          {eltSzoveg ? <span className={cn("font-semibold", tenySzin)}>{eltSzoveg}</span> : null}
        </span>
      </Link>
      {maOdaerhet && !r.teny && r.allapot !== "kesz" ? (
        <div className="pl-9 text-[13px] font-semibold text-[var(--f2-amb)]" title="A terv a megbízás napja (hazamegy, akkor viszi). Ha átveszik előbb, a vezetési időbe még belefér — érdemes telefonálni (nyitvatartást a rendszer nem ismer).">
          ☎ {napSzo(maOdaerhet, ma)} ~{hhmm(maOdaerhet)}-ra odaérhet — ha átveszik
        </div>
      ) : null}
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
  const maOdaerhet = new Map<number, string>();
  const em = e?.megallok ?? [];
  for (let k = 1; k <= Math.min(hatra.length, em.length); k++) {
    const sor = hatra[hatra.length - k];
    const m = em[em.length - k];
    if (sor.r.tipus === "megallo" && sor.r.felLe === m.tipus) {
      becsult.set(sor.i, m.erkezes);
      if (m.maOdaerhet) maOdaerhet.set(sor.i, m.maOdaerhet);
    }
  }
  return (
    <>
      {sorok.map((r, i) => r.tipus === "allas"
        ? <AllasSor key={`a${i}`} a={r.allas} varos={null} />
        : r.tipus === "megallo" ? <MegalloSor key={`m${i}`} r={r} becsult={becsult.get(i)} maOdaerhet={maOdaerhet.get(i)} ma={ma} /> : null)}
    </>
  );
}

/** A megbízás id → jegy (pecsétek, díj) — a Megbízások lap adatából, hogy a fuvar a napjában mutassa az életútját. */
export type JegyTerkep = Map<string, Jegy>;

function MaMegallok({ sorok, jegyek, eredmeny, ma, szerk = false }: { sorok: TukorSor[]; jegyek?: JegyTerkep; eredmeny?: Map<string, FuvarEredmeny>; ma?: string; szerk?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      {fuvarCsoportok(sorok).map((cs, i) => {
        const f = cs.fuvar;
        if (!f) return <CsoportSorok key={`g${i}`} sorok={cs.sorok} />;
        if (lezartCsoport(cs)) {
          const o = lezartOsszegzes(cs);
          return (
            <details key={`f${f.fuvarId}`} className="text-[13px] opacity-90 open:opacity-100">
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
          <div key={`f${f.fuvarId}`} className={cn(st.kartya, f.jelleg === "sajat" && st.sajat)}>
            {/* „9 · Partner-fejsáv” kártya (2026-12-05): felül a partner, a díj és a #szám; alatta a mai megállók; legalul a betűs pecsétek. */}
            <Link href={reszlet(f.fuvarId)} className={cn(st.fejsav, "hover:underline")} title={f.hivatkozas ? `${f.partner} · ${f.hivatkozas}` : f.partner}>
              <b className="min-w-0 truncate font-bold">{fejsavNev(f.partner)}</b>
              <span className="ml-auto flex shrink-0 items-baseline gap-1.5">{j ? <RovidDij j={j} /> : null}<span className={cn("text-[11px]", MEDDO)}>#{f.fuvarId}</span></span>
            </Link>
            <div className="flex flex-col gap-1 px-2 pb-1 pt-1">
              <CsoportSorok sorok={cs.sorok} e={eredmeny?.get(String(f.fuvarId))} ma={ma} />
              {j ? <PecsetSor pecsetek={j.pecsetek} lejelent={szerk && j.sor.allapot !== "ellenorzesre_var" ? { fuvarId: j.sor.id, felrako: varosNev(j.sor.felrako ?? "") || null, lerako: varosNev(j.sor.lerako ?? "") || null } : undefined} /> : null}
            </div>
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

/** A Térkép · Ajánlat lap, a kalkulátor kitöltve (2026-12-09: a „Merre keress” irányai megszűntek — a link a kiürülés helyét adja át). */
const ajanlatLap = (honnan?: string | null, hova?: string | null, indulas?: { hely: string | null; kocsi: string | null }) => {
  const p = new URLSearchParams();
  if (honnan) p.set("honnan", honnan);
  if (hova) p.set("hova", hova);
  // 2026-12-09: a kocsi kiürülési helye az indulási mezőbe kerül (onnan üresen az első felrakóig).
  if (indulas?.hely) p.set("indulas", indulas.hely);
  if (indulas?.kocsi) p.set("kocsi", indulas.kocsi);
  const q = p.toString();
  return q ? `/fuvarozas2/timocom?${q}` : "/fuvarozas2/timocom";
};

function ResKartya({ r }: { r: Res }) {
  return (
    <Link
      href={ajanlatLap(r.honnan, r.haza ? "4234 Szakoly" : r.hova)}
      className="block rounded-xl bg-white px-3 py-2 ring-2 ring-[var(--f2-red)]/50 hover:ring-[var(--f2-red)]"
    >
      <div className="text-sm font-semibold text-[var(--f2-red)]">Rés · {r.hugo ? "" : "≈ "}{km(r.km)} km üres</div>
      <div className={cn("truncate text-[13px]", MEDDO)}>{r.honnan} → {r.haza ? "haza" : r.hova}</div>
    </Link>
  );
}

function FuvarKartya({ f, e, szerep, j, szerk = false }: { f: NapCella["fuvarok"][number]; e?: FuvarEredmeny; szerep: "teljes" | "utolso" | "kozep"; j?: Jegy; /** Szerkesztési jog: az üres pecsét kattintható (lejelentés). */ szerk?: boolean }) {
  const jel = fuvarJel(f.allapot);
  // A már felrakott fuvarnál (ma-mód) a lánc a lerakóval kezd: ott nincs „fel” (#373, 2026-11-13: „fel 09:21” a lerakó volt).
  const fel = e?.megallok.find((m) => m.tipus === "felrako");
  const le = e ? [...e.megallok].reverse().find((m) => m.tipus === "lerako") : undefined;
  // Egy megbízás EGY dobozt kap (a felrakás napján). A többi napján csak egy sor utal rá (2026-12-03).
  if (szerep !== "teljes") {
    return (
      <Link href={reszlet(f.id)} className={cn("block px-1 text-[13px] hover:underline", MEDDO)}>
        ↑ #{f.id} {f.cim} · {szerep === "utolso"
          ? `lerakás ${f.leVaros} (megbízás szerint)${le ? (le.erkezes.slice(0, 10) < f.leNap ? ` · a kocsi már ${napSzo(le.erkezes)} ~${hhmm(le.erkezes)} odaér` : ` · várható ${hhmm(le.erkezes)}`) : ""}${le?.maOdaerhet ? ` · ☎ ${napSzo(le.maOdaerhet)} ~${hhmm(le.maOdaerhet)}-ra odaérhet, ha átveszik` : ""}`
          : "úton"}
      </Link>
    );
  }
  const t = e?.legszukebbTartalek ?? null;
  // Ha a becslés más napra esik, mint a megbízás napja, a nap is kiírva (2026-12-05: „fel 06:13” a hétfői kártyán keddi idő volt).
  // A kártya a felrakás napján áll: ami nem arra a napra esik, annál a nap is kiírva (2026-12-05: „le 06:35” keddi idő volt a hétfői kártyán).
  const napos = (t: string) => (t.slice(0, 10) === f.felNap ? hhmm(t) : `${napSzo(t)} ${hhmm(t)}`);
  const csuszik = !!fel && fel.kezdes.slice(0, 10) > f.felNap;
  const meta = [
    fel ? `fel ${napos(fel.kezdes)}` : null,
    le && le !== fel ? `le ${e?.becsles ? "várható " : ""}${napos(le.erkezes)}` : null,
    e ? `${km(e.rakottKm)} km${e.uresKmElotte > 0 ? ` · ${km(e.uresKmElotte)} üres` : ""}` : null,
  ].filter(Boolean).join(" · ");
  return (
    // „9 · Partner-fejsáv” kártya (2026-12-05) — ugyanaz, mint a Megbízások lapon: fejsáv (partner, #szám), útvonal + díj, betűs pecsétek, alatta az idők.
    <Link href={reszlet(f.id)} className={cn("block", st.kartya, f.sajat && st.sajat, jel === "kesz" && "opacity-60")} title={`${f.cim} · #${f.id}`}>
      <div className={st.fejsav}>
        <b className="min-w-0 truncate font-bold">{fejsavNev(f.cim)}</b>
        <span className={cn("ml-auto shrink-0 text-[11px]", MEDDO)}>#{f.id}</span>
      </div>
      <div className="px-2 pb-1 pt-0.5">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 truncate text-[13px] font-semibold">{f.felVaros} → {f.leVaros}</span>
          <span className="ml-auto shrink-0">{j ? <RovidDij j={j} /> : !f.sajat && e?.dijFt != null ? <b className="text-[13px] tabular-nums">{ftSzoveg(e.dijFt)}</b> : null}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          {j ? <PecsetSor pecsetek={j.pecsetek} lejelent={szerk && j.sor.allapot !== "ellenorzesre_var" ? { fuvarId: j.sor.id, felrako: varosNev(j.sor.felrako ?? "") || null, lerako: varosNev(j.sor.lerako ?? "") || null } : undefined} /> : null}
          {jel === "kesz" ? <span className="shrink-0 text-xs font-semibold text-[var(--f2-mint)]">✓ kész</span> : jel === "uton" ? <span className="shrink-0 text-xs font-semibold text-primary">úton</span> : null}
          {t != null ? (
            <span className={cn("ml-auto shrink-0 text-xs font-semibold tabular-nums", t < 0 ? "text-[var(--f2-red)]" : t < 60 ? "text-[var(--f2-amb)]" : MEDDO)} title={t >= 0 ? `${t} perc tartalék` : `${-t} perc késés`}>
              {t < 0 ? "−" : "+"}{Math.abs(t)} p
            </span>
          ) : null}
        </div>
        {meta || csuszik ? <div className={cn("truncate text-xs tabular-nums", csuszik ? "font-semibold text-[var(--f2-red)]" : MEDDO)} title={csuszik ? "A becslés szerint a felrakás nem fér bele a megbízás napjába" : undefined}>{csuszik ? "csúszik · " : ""}{meta}</div> : null}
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

const NAP_ROVID = ["V", "H", "K", "Sze", "Cs", "P", "Szo"];
const napRovid = (iso: string) => NAP_ROVID[new Date(`${iso}T12:00:00Z`).getUTCDay()];

/** Erős nap-fejléc a kocsi halvány színében; több egymást követő üres nap egy sávba vonva („H–Sze · dec. 7.–9.”). */
function NapSzakasz({ nap, ig, jobb }: { nap: string; ig?: string; jobb?: string }) {
  const cim = ig && ig !== nap ? `${napRovid(nap)}–${napRovid(ig)} · ${napSzakaszCim(nap).split(" · ")[1]}–${Number(ig.slice(8, 10))}.` : napSzakaszCim(nap);
  return (
    <div className="flex items-baseline justify-between gap-2 rounded-lg bg-[color-mix(in_srgb,var(--kc)_17%,white)] px-2.5 py-1 text-[13px] font-bold text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,.7)]">
      <span>{cim}</span>
      {jobb ? <span className={cn("font-medium", MEDDO)}>{jobb}</span> : null}
    </div>
  );
}

/** Egy nem mai nap: tömör kártyák, rés, szabad / távollét — a getTervezesHet cellájából. */
function NapTartalom({ kocsi, c, szerk, jegyek, lathato, maMutatja }: { kocsi: HetKocsi; c: NapCella; szerk: boolean; jegyek?: JegyTerkep; /** A lapon megjelenő (nem mai) napok. */ lathato?: Set<string>; /** A mai blokkban már dobozt kapott fuvarok. */ maMutatja?: Set<string> }) {
  const ut = kocsi.utemterv ?? null;
  const eredmeny = new Map((ut?.fuvarok ?? []).map((e) => [e.id, e]));
  const m = ut?.napok.find((x) => x.nap === c.nap);
  const bej = kocsi.bejegyzesek?.[c.nap] ?? [];
  const tav = kocsi.tavollet?.[c.nap] ?? null;
  // A fuvar szerepe a sorban: az első cella, ahol megjelenik = felrakó nap, az utolsó = lerakó nap.
  const elso = new Map<string, string>(), utolso = new Map<string, string>();
  // Az „első” a LÁTHATÓ napok közül az első: ha a felrakás napja nincs a lapon (pl. pénteken előre rakodott,
  // szombaton nézzük), a doboz az első látható napjára kerül — különben a fuvarnak sehol nem lenne doboza (2026-12-05).
  for (const x of kocsi.cellak) for (const f of x.fuvarok) {
    if (!elso.has(f.id) && (!lathato || lathato.has(x.nap)) && !maMutatja?.has(f.id)) elso.set(f.id, x.nap);
    utolso.set(f.id, x.nap);
  }
  const szerep = (id: string): "teljes" | "utolso" | "kozep" => (elso.get(id) === c.nap ? "teljes" : utolso.get(id) === c.nap ? "utolso" : "kozep");
  return (
    <div className="flex flex-col gap-1.5">
      {tav ? <TavolletBlokk t={tav} utkozik={c.fuvarok.length > 0} /> : null}
      {/* Útvonal-sorrendben: minden üres út közvetlenül az elé a fuvar elé, amelyhez vezet. */}
      {c.resek.filter((r) => !r.haza && !c.fuvarok.some((f) => f.id === r.elott)).map((r) => <ResKartya key={r.kulcs} r={r} />)}
      {c.fuvarok.map((f) => (
        <div key={f.id} className="flex flex-col gap-1.5">
          {c.resek.filter((r) => !r.haza && r.elott === f.id).map((r) => <ResKartya key={r.kulcs} r={r} />)}
          <FuvarKartya f={f} e={eredmeny.get(f.id)} szerep={szerep(f.id)} j={jegyek?.get(f.id)} szerk={szerk} />
        </div>
      ))}
      {bej.map((b) => <BejegyzesSor key={`${b.id}-${b.alkalom}`} b={b} szerk={szerk} e={eredmeny.get(bejegyzesFuvarId(b))} />)}
      {c.resek.filter((r) => r.haza).map((r) => <ResKartya key={r.kulcs} r={r} />)}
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
    <section className="flex flex-col gap-1.5" aria-label="Ma">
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
        <MaMegallok sorok={k.sorok} jegyek={jegyek} eredmeny={eredmeny} ma={adat.ma} szerk={szerk} />
      ) : cellaFuvar ? (
        <div className="flex flex-col gap-1.5">
          {cella.fuvarok.map((f) => <FuvarKartya key={f.id} f={f} e={eredmeny.get(f.id)} szerep="teljes" j={jegyek?.get(f.id)} szerk={szerk} />)}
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
  return <div className="truncate text-xs font-semibold tabular-nums" title={`Naptári hét, hétfőtől vasárnapig: ${reszek.join(" · ")}`}>Hét: {reszek.join(" · ")}</div>;
}


export function MaHetKocsi({ k, adat, het, sav, hetSor, szerk, jegyek, sorszam = 0 }: {
  k: MaKocsi;
  adat: MaVaszon;
  het: TervezesHet | null;
  sav: KocsiSav | null;
  hetSor: KihasznaltsagSor | null | undefined;
  szerk: boolean;
  jegyek?: JegyTerkep;
  /** Hányadik oszlop (0–3) — ez adja a színét. */
  sorszam?: number;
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
  const napok = het && kocsi ? megjelenitettNapok(het.napok, adat.ma, het.ezAHet) : null;
  const cellak = new Map((kocsi?.cellak ?? []).map((c) => [c.nap, c]));
  // „Végez várhatóan”: a mai nap zárása a becslő motorból (előreállás / hazaérkezés / napi pihenő).
  const maMerleg = kocsi?.utemterv?.napok.find((x) => x.nap === adat.ma) ?? null;
  // A becslés azzal számol, hogy a kocsi a későbbi napra szóló megállónál is rakodhat, amint odaér — ez nem biztos.
  const maKoraiRakodas = (kocsi?.utemterv?.fuvarok ?? []).some((f) => f.megallok.some((m) => m.nap != null && m.kezdes.slice(0, 10) === adat.ma && m.nap > adat.ma));

  const szin = OSZLOP_SZIN[sorszam % OSZLOP_SZIN.length];
  const nemDolgozik = !!k.helykitolto || !!k.varakozo;
  const uton = !nemDolgozik && (k.sebesseg ?? 0) > 0;
  const keves = (k.tachoNapiHatraPerc ?? 999) < KEVES_TACHO_PERC;
  const allapotSzoveg = nemDolgozik ? (k.helykitolto ?? "még nem dolgozik")
    : pirula ? `${pirula.szoveg}${pirula.felkialto ? " !" : ""}${k.sebesseg && k.sebesseg > 0 ? ` · ${Math.round(k.sebesseg)} km/h` : ""}` : "—";
  const helySzoveg = [k.allapot?.hely, k.napiKm != null ? `${k.napiKm.toLocaleString("hu-HU")} km ma` : null].filter(Boolean).join(" · ");
  const vegezSzoveg = maMerleg?.vegez ? `~${hhmm(maMerleg.vegez.ido)} ${maMerleg.vegez.varos}${maKoraiRakodas ? "*" : ""}`
    : maMerleg?.napiPihenoTol ? `pihenő ~${hhmm(maMerleg.napiPihenoTol)}` : "—";
  const vegezIdo = maMerleg?.vegez ? `~${hhmm(maMerleg.vegez.ido)}${maKoraiRakodas ? "*" : ""}` : maMerleg?.napiPihenoTol ? `~${hhmm(maMerleg.napiPihenoTol)}` : "—";
  const tankSzin = (k.tankL ?? 999) < 150 ? "text-[#ff8a80]" : (k.tankL ?? 999) < 300 ? "text-[#ffd27a]" : "";
  const vegezCim = maMerleg?.vegez
    ? `Becslés: ${vegezHol(maMerleg.vegez)}${maKoraiRakodas ? " — csak akkor, ha a későbbi napra szóló megállónál már ma rakodhat" : ""}`
    : "Becslés a hátralévő megállókból, a vezetési szabályokból és a napzárás szabályából";
  // A nem mai napok: az egymást követő üres napok egy sávba vonva.
  const uresNap = (nap: string) => {
    const c = cellak.get(nap);
    const m = kocsi?.utemterv?.napok.find((x) => x.nap === nap);
    return !!c && !c.fuvarok.length && !c.resek.length && !(kocsi?.bejegyzesek?.[nap]?.length) && !kocsi?.tavollet?.[nap] && !(m && (m.vegez || m.vezetesPerc > 0 || m.napiPihenoTol || m.kamionstop));
  };
  const lathato = new Set((napok ?? []).filter((n) => n !== adat.ma));
  // Amit a mai blokk mutat (a mai megállók fuvarjai, vagy megálló nélkül a mai cella fuvarjai).
  const maMutatja = new Set<string>(k.sorok.length > 0
    ? k.sorok.flatMap((r) => ("fuvarId" in r && r.fuvarId != null ? [String(r.fuvarId)] : []))
    : (kocsi?.cellak.find((x) => x.nap === adat.ma)?.fuvarok ?? []).map((f) => f.id));
  const csoportok: { tol: string; ig: string; ures: boolean }[] = [];
  for (const nap of (napok ?? []).filter((n) => n !== adat.ma)) {
    const u = uresNap(nap);
    const elozo = csoportok[csoportok.length - 1];
    if (u && elozo?.ures && nap > adat.ma) elozo.ig = nap; else csoportok.push({ tol: nap, ig: nap, ures: u });
  }

  return (
    <article
      className={cn("flex min-h-0 flex-col xl:h-full", st.oszlop, bajban && "ring-2 ring-inset ring-[var(--f2-red)]")}
      style={{ "--kc": szin.c, "--kl": szin.l } as CSSProperties}
      aria-label={k.sofor ?? k.cimke}
    >
      {/* Fejléc (3 + 8 terv): színes tömb a rendszámmal, sötét üveg az állapottal, a határon a vezetési idő órája. Mind a 4 kocsinál ugyanaz. */}
      <header className={cn("relative z-[1] shrink-0 border-b-4 border-[var(--kl)] text-white", st.fejlec, uton && st.uton)}>
        <div className="relative flex">
          <div className="flex min-h-[84px] w-[38%] flex-col justify-center gap-0.5 whitespace-nowrap bg-[linear-gradient(180deg,var(--kc),color-mix(in_srgb,var(--kc)_62%,black))] py-2 pl-2.5 pr-[42px] shadow-[inset_-8px_0_12px_rgba(0,0,0,.25)]">
            <span className={cn("truncate font-extrabold leading-tight tracking-tight [text-shadow:0_1px_3px_rgba(0,0,0,.55)]", k.sofor ? "text-[17px]" : "text-sm")}>{k.sofor ?? (nemDolgozik ? k.cimke : "sofőr: —")}</span>
            {k.kod && !nemDolgozik ? (
              <Link href={kocsiLapHref(k.kod)} className="truncate text-xs font-semibold opacity-90 [text-shadow:0_1px_2px_rgba(0,0,0,.45)] hover:underline" title={k.cimke}>{k.rendszam ?? k.kod}</Link>
            ) : k.sofor ? <span className="truncate text-xs font-semibold opacity-90">{k.cimke}</span> : null}
            {k.kod ? <span className="truncate text-[11.5px] opacity-85" title={`A tachográfban lévő / utolsó kártya (Ecofleet)${k.kartyaNev ? `: ${k.kartyaNev}` : ""}`}>🪪 {k.kartyaNev ?? "—"}</span> : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 bg-[linear-gradient(160deg,#1c2c3c,#0d1b24)] py-2 pl-[42px] pr-2 shadow-[inset_0_1px_0_rgba(255,255,255,.14)]">
            <b className="line-clamp-2 text-[15px] leading-tight text-[var(--kl)]">{uton ? <span className={st.elo} aria-hidden /> : null}{allapotSzoveg}</b>
            <span className="line-clamp-2 text-[13px] font-medium leading-tight text-white">{nemDolgozik ? "" : helySzoveg || "—"}</span>
            {k.allasSzoveg && k.kod ? <span className="truncate text-xs text-[#cfe3ee]">{k.allasSzoveg}</span> : null}
            {gps && !nemDolgozik ? <span className="truncate text-xs text-[#ffd27a]">{gps}</span> : null}
          </div>
          <div
            className={cn("absolute left-[38%] top-1/2 z-[2] -ml-[38px] -mt-[38px] flex size-[76px] items-center justify-center rounded-full", csik != null ? st.ora : st.oraUres, csik != null && uton && st.oraMegy)}
            style={{ "--f2-cel": csik ?? 0, "--f2-szin": keves ? "#ff6b5e" : szin.l, ...(csik == null ? { background: "#4a5566" } : {}) } as CSSProperties}
            role="meter" aria-label="Napi vezetési idő hátra" aria-valuemin={0} aria-valuemax={100} aria-valuenow={csik ?? 0}
            title={[k.vezetesForras === "tacho" ? "Tachográf-adat (Ecofleet)" : k.vezetesSor ? `GPS-becslés: ${k.vezetesSor}` : null, k.hetiSor, k.tacho?.reszletek].filter(Boolean).join("\n") || undefined}
          >
            {uton ? <span className={st.gyuru} aria-hidden /> : null}
            <div className={cn("flex size-[60px] flex-col items-center justify-center rounded-full", st.oraKozep)}>
              <b className={cn("text-[19px] font-extrabold leading-none tabular-nums", keves ? "text-[var(--f2-red)]" : "text-foreground")}>{k.tachoNapiHatraPerc != null ? oraPerc(k.tachoNapiHatraPerc) : "—"}</b>
              <span className="mt-0.5 text-[11px] font-semibold text-[#3a4352]">vezethet</span>
            </div>
          </div>
        </div>
        {/* Műszerfal-sáv (2026-12-05, „8”): 6 egyforma cella, mind a 4 kocsinál ugyanott; nincs adat → „—”. */}
        <div className="grid grid-cols-6 border-t border-white/15 bg-[#0d1b24] pb-1.5 pt-1 text-center tabular-nums">
          {([
            ["kezdett", k.maKezdett ?? "—", "A mai munkanap kezdete a tachográf szerint (ha nincs: a GPS első indulása)", ""],
            ["végez", vegezIdo, vegezCim + (maMerleg?.vegez ? `\n${vegezSzoveg}` : ""), "text-[var(--kl)]"],
            ["legk.", k.tachoMuszakVege ?? "—", "A tachográf szerint eddig tart a mai műszak", ""],
            ["tank", k.tankL != null ? `${k.tankL.toLocaleString("hu-HU")} l` : "—", "Tartályszint (Ecofleet)", tankSzin],
            ["l/100", k.maiL100 != null ? k.maiL100.toLocaleString("hu-HU") : "—", "Mai fogyasztás a CAN-ból (20 km alatt nincs)", ""],
            ["rakomány", nemDolgozik ? "—" : rakottMegallokbol(k.sorok), k.rakomanyCim ?? "A megbízások szerint (felrakva, még nincs lerakva)", ""],
          ] as const).map(([cim, ertek, title, szinOszt], i) => (
            <div key={cim} title={title} className={cn("min-w-0 px-0.5", i > 0 && "border-l border-white/10")}>
              <div className="truncate text-[10.5px] opacity-75">{cim}</div>
              <b className={cn("block truncate text-[14.5px]", szinOszt)}>{ertek}</b>
            </div>
          ))}
        </div>
        {/* „Meddig ér ma” (2026-12-09, „3 · HAZA sor”): haza mindig, a napzárás helye felé is, ha más. Mind a 4 kártyán ott a HAZA sor. */}
        {(k.meddig?.length ? k.meddig : [null]).map((m, i) => (
          <div
            key={m?.cel ?? i}
            title={m?.cim ?? "Hazaér-e ma a tachó szerinti vezethető idővel — csak dolgozó kocsinál, élő GPS- és tachó-adattal"}
            className={cn("flex items-center gap-2 whitespace-nowrap border-t border-white/12 px-2.5 py-1 text-[13px] text-white",
              m == null ? "bg-[#13222e]" : m.ok ? "bg-[rgba(46,160,90,.30)]" : "bg-[rgba(230,120,40,.32)]")}
          >
            <b className="shrink-0 text-[11px] uppercase tracking-wide opacity-80">{m == null || m.cel === "Haza" ? "Haza" : m.cel}</b>
            {m == null ? <b className="opacity-70">—</b>
              : m.ok ? (<><b>✓ ~{m.ido}</b><span className="truncate opacity-85">marad {m.marad}</span></>)
              : (<><b className="shrink-0">✗ {m.hianyKm} km hiányzik</b><span className="truncate opacity-85">vége ~{m.ido}{m.hol ? ` · ${m.hol}` : ""}</span></>)}
          </div>
        ))}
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

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2 pb-2 pt-2.5">
        {nemDolgozik ? (
          <div className={cn("mx-1 mt-3 rounded-xl border border-dashed border-[color-mix(in_srgb,var(--kc)_55%,white)] bg-white/60 px-3 py-3.5 text-center text-[13px]", MEDDO)}><b className="block text-[15px] text-foreground">{k.helykitolto ?? "még nem dolgozik"}</b>Nincs megbízása.</div>
        ) : (
          <>
            <NapSzakasz nap={adat.ma} jobb="ma" />
            <MaBlokk k={k} kocsi={kocsi} adat={adat} piheno={piheno} szerk={szerk} jegyek={jegyek} />
            {napok ? (
              csoportok.map((g) => {
                const c = cellak.get(g.tol);
                return (
                  <div key={g.tol} className={cn("flex flex-col gap-1.5", g.ig < adat.ma && "opacity-55")}>
                    <NapSzakasz nap={g.tol} ig={g.ig} jobb={g.ures ? (g.tol === g.ig && nemMunkanap(g.tol) ? "pihenőnap" : "szabad") : undefined} />
                    {!g.ures && c && kocsi ? <NapTartalom kocsi={kocsi} c={c} szerk={szerk} jegyek={jegyek} lathato={lathato} maMutatja={maMutatja} /> : null}
                  </div>
                );
              })
            ) : (
              <>
                <NapSzakasz nap={adat.holnap} jobb={!k.holnap.length && !k.tavolletHolnap ? (k.holnapFolytatodik ? "a mai fuvar folytatódik" : "szabad") : undefined} />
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
                </div>
              </>
            )}
          </>
        )}
      </div>

      <footer className={cn("flex shrink-0 flex-col gap-0.5 border-t border-foreground/10 px-2.5 py-1.5", st.lab)}>
        <HetSor s={heti} />
        {sav?.szabad && !nemDolgozik ? (
          <div className={cn("truncate text-xs", MEDDO)}>
            {sav.szabad.honnan ? "Üres út" : "Szabad"}: <b className="text-foreground">{sav.szabad.cimke}</b>
            {sav.szabad.honnan ? ` ${sav.szabad.honnan}-től${sav.szabad.km != null ? ` ${km(sav.szabad.km)} km` : ""}` : ""}
            {" · "}
            <Link
              href={ajanlatLap(null, null, { hely: sav.szabad.honnan, kocsi: k.kod })}
              className="font-semibold text-foreground underline"
            >
              fuvart keresek
            </Link>
          </div>
        ) : null}
      </footer>
    </article>
  );
}


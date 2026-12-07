import type { CSSProperties } from "react";
import Link from "next/link";
import { formatFt } from "@/components/fuvarozas2/kozos";
import { megbizasCim, utolsoVaros, varos } from "@/lib/megbizasok/megjelenites";
import { munkaasztalLink, type MunkaasztalSzuro } from "@/components/fuvarozas2/munkaasztal";
import { SzamlazasiSegedGomb } from "@/components/fuvarozas2/szamlazasi-seged";
import { JovahagyasGomb } from "@/components/fuvarozas2/ma-het-gombok";
import { HaviSzerkeszto, HuzhatoJegy, SinCel } from "@/components/fuvarozas2/kocsi-sinek-gombok";
import { PECSET_NEVEK, eFt, type Pecset } from "@/lib/fuvarozas2/kocsi-sinek-alap";
import type { Jegy, KocsiSinekAdat, Sin } from "@/lib/fuvarozas2/kocsi-sinek";
import { OSZLOP_SZIN } from "@/lib/fuvarozas2/kocsi-szinek";
import { cn } from "@/lib/utils";
import { PecsetLejelento } from "./pecset-lejelento";
import st from "./ma-het.module.css";

// Megbízások asztali nézete: „Kocsi-sínek” (2026-11-18, Budaházi Zoltán, Q5b-F
// terv — claude/megbizasok-kocsi-sinek-terv.md). Fent a hónap 5 száma, alatta
// kereső, az Elvinni-tálca, majd kocsinként egy sín pecsétes jegyekkel.
// 4 pecsét: beérkezés · felvétel · lerakás · számla (saját fuvarnál 3).

const SZIN: Record<Jegy["szin"], string> = {
  piros: "var(--f2-red)", sarga: "var(--f2-amb)", beerkezes: "#8e8e93", felvetel: "var(--f2-blue)",
  lerakas: "var(--f2-blue)", szamla: "#6a3bc4", kesz: "var(--f2-mint)",
};

/** A pecsétek betűvel (2026-12-05, „9 · Partner-fejsáv” kártya): B · F · L · Sz — zöld = megvan (a dátum az egér alatt),
 *  kék keret = a következő, lejelenthető lépés, piros / sárga = késik, szürke = még nincs. */
const PECSET_BETU = ["B", "F", "L", "Sz"] as const;
export function PecsetSor({ pecsetek, lejelent }: {
  pecsetek: Pecset[];
  /** Régi méret-kapcsoló; a betűs pecsétnek egy mérete van. */
  kicsi?: boolean;
  /** Ha meg van adva (szerkesztési joggal): az első üres Felvétel / Lerakás pecsét kattintható, ott jelenthető le. */
  lejelent?: { fuvarId: string; felrako?: string | null; lerako?: string | null };
}) {
  const elsoUres = lejelent ? pecsetek.find((p) => (p.kulcs === "felvetel" || p.kulcs === "lerakas") && !p.nap)?.kulcs : undefined;
  return (
    <span className="flex shrink-0 gap-0.5">
      {pecsetek.map((p, i) => {
        const cim = `${PECSET_NEVEK[i]}${p.nap ? ` · ${p.nap}` : p.keso !== "nem" ? " · késik" : ""}`;
        const alap = "inline-flex h-[15px] min-w-4 shrink-0 items-center justify-center rounded-[3px] px-0.5 text-[9px] font-extrabold leading-none";
        if (lejelent && p.kulcs === elsoUres) {
          return <PecsetLejelento key={p.kulcs} fuvarId={lejelent.fuvarId} tipus={p.kulcs === "felvetel" ? "felrako" : "lerako"} hely={p.kulcs === "felvetel" ? lejelent.felrako : lejelent.lerako} keso={p.keso} betu={PECSET_BETU[i]} />;
        }
        const szin = p.nap ? "bg-[var(--f2-mint)] text-white"
          : p.keso === "piros" ? "bg-[var(--f2-red)] text-white"
          : p.keso === "sarga" ? "bg-[var(--f2-amb)] text-white"
          : "text-muted-foreground/60 ring-1 ring-inset ring-foreground/15";
        return <span key={p.kulcs} title={cim} className={cn(alap, szin)}>{PECSET_BETU[i]}</span>;
      })}
    </span>
  );
}

/** A kártya fejsávjába a partner: saját fuvarnál a Well-Worn helyett a másik fél („Well-Worn → Fabrika” → „Fabrika”). */
export function fejsavNev(cim: string): string {
  const reszek = cim.split("→").map((x) => x.trim()).filter(Boolean);
  if (reszek.length < 2) return cim;
  return [...reszek].reverse().find((x) => !/well-?\s?worn/i.test(x)) ?? reszek[reszek.length - 1];
}

/** Rövid díj a kártyára: „178 e Ft” / „300 €” (az egér alatt a pontos összeg és a forint-érték). */
export function RovidDij({ j }: { j: Jegy }) {
  const s = j.sor;
  if (s.jelleg === "sajat" || s.fuvardij == null) return null;
  const eur = (s.fuvardij_penznem || "").toUpperCase() === "EUR";
  const pontos = formatFt(Number(s.fuvardij), s.fuvardij_penznem || "Ft");
  const cim = eur ? `${pontos}${j.dijFt != null ? ` ≈ ${formatFt(Math.round(j.dijFt))}` : ""}${j.arfolyamElozetes ? " · előzetes árfolyam" : ""}` : pontos;
  return <b className="shrink-0 whitespace-nowrap text-[13px] tabular-nums" title={cim}>{eur ? `${Math.round(Number(s.fuvardij)).toLocaleString("hu-HU")} €` : eFt(Number(s.fuvardij))}</b>;
}

export function Dij({ j, tomor = false }: { j: Jegy; /** Egy sorban: az összeg, mellette kicsiben a forint-érték. */ tomor?: boolean }) {
  const s = j.sor;
  if (s.jelleg === "sajat") return <span className="rounded-full bg-[#1d7a2a] px-2 py-0.5 text-[10px] font-semibold text-white">saját</span>;
  if (s.fuvardij == null) return <span className="text-xs text-muted-foreground">nincs díj</span>;
  const eur = (s.fuvardij_penznem || "").toUpperCase() === "EUR";
  return (
    <span className={tomor ? "flex items-baseline gap-1.5 whitespace-nowrap" : "block text-right"}>
      <b className="whitespace-nowrap text-sm font-semibold tabular-nums">{formatFt(Number(s.fuvardij), s.fuvardij_penznem || "Ft")}</b>
      {eur && tomor ? (
        <span className="text-[11px] text-muted-foreground" title={`${j.arfolyam ? `MNB ${j.arfolyam.toFixed(1).replace(".", ",")}` : "árfolyam nincs"}${j.arfolyamElozetes ? " · előzetes: a számla napján érvényes árfolyamra vált" : ""}`}>
          {j.dijFt != null ? `≈ ${Math.round(j.dijFt / 1000).toLocaleString("hu-HU")} e Ft` : "árf. nincs"}
        </span>
      ) : eur ? (
        <span className="block whitespace-nowrap text-[11px] text-muted-foreground" title={j.arfolyamElozetes ? "Előzetes: a mai MNB-árfolyamon; a számla napján érvényes árfolyamra vált." : `MNB ${j.arfolyamNap}`}>
          {j.dijFt != null ? `≈ ${formatFt(Math.round(j.dijFt))}` : "árfolyam nincs"}{j.arfolyam ? ` · ${j.arfolyam.toFixed(1).replace(".", ",")}` : ""}{j.arfolyamElozetes ? " · előzetes" : ""}
        </span>
      ) : null}
    </span>
  );
}

function JegyKartya({ j, szuro, huzhatoNap, szerkesztheto, szamlazhat = false }: { j: Jegy; szuro: MunkaasztalSzuro; /** Tálcán: húzható, ezzel a nappal kerül kocsira. */ huzhatoNap?: string; szerkesztheto: boolean; szamlazhat?: boolean }) {
  const s = j.sor;
  const href = munkaasztalLink(szuro, { reszlet: s.id, elvinni: undefined, uj: false, ujBer: false, szerk: false });
  const sajat = s.jelleg === "sajat";
  const jovahagyando = szerkesztheto && s.jelleg === "ber" && s.allapot === "ellenorzesre_var";
  // Lerakta a sofőr, számla még nincs: „Számlázok” — a számla minden mezője másolható (Számlázási segéd).
  const szamlazando = s.jelleg === "ber" && !s.szamla_szam && j.pecsetek.some((p) => p.kulcs === "lerakas" && p.nap);
  const keses = j.szin === "piros" || j.szin === "sarga";
  const cim = megbizasCim(s);
  // „9 · Partner-fejsáv” kártya (2026-12-05): a teendő gombja a kártya jobb alsó sarkában, a linken kívül — nem nyújtja meg a kártyát.
  const belso = (
    <div className={cn(st.kartya, sajat && st.sajat)} style={keses ? { borderLeftColor: SZIN[j.szin] } : undefined}>
      <Link href={href} scroll={false} className="block" title={`${cim} · #${s.id}`}>
        <span className={st.fejsav}>
          <b className="min-w-0 truncate font-bold">{fejsavNev(cim)}</b>
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">#{s.id}</span>
        </span>
        <span className="block px-2 pt-0.5">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-[13px] font-semibold">{varos(s.felrako)} → {utolsoVaros(s.lerako)}</span>
            <span className="ml-auto"><RovidDij j={j} /></span>
          </span>
        </span>
      </Link>
      {/* A pecsétek sora a linken kívül: a teendő gombja (Számlázok / Jóváhagy) a sorban áll, nem nyújtja meg a kártyát. */}
      <div className="flex items-center gap-1.5 px-2 pb-1">
        <PecsetSor pecsetek={j.pecsetek} lejelent={szerkesztheto && !["ellenorzesre_var", "lezart"].includes(s.allapot ?? "") ? { fuvarId: s.id, felrako: varos(s.felrako), lerako: utolsoVaros(s.lerako) } : undefined} />
        {j.lepesbenNap > 0 ? <span className={cn("whitespace-nowrap text-[11px] tabular-nums", j.szin === "piros" ? "font-bold text-[var(--f2-red)]" : "text-muted-foreground")} title="Ennyi napja van ebben a lépésben">{j.lepesbenNap} n</span> : null}
        {jovahagyando || szamlazando ? (
          <span className="ml-auto flex shrink-0 gap-1">
            {jovahagyando ? <JovahagyasGomb megbizasId={s.id} kicsi /> : null}
            {szamlazando ? <SzamlazasiSegedGomb megbizasId={s.id} elszamolasJog={szamlazhat} kicsi /> : null}
          </span>
        ) : null}
      </div>
    </div>
  );
  return szerkesztheto && huzhatoNap
    ? <HuzhatoJegy id={s.id} jelleg={s.jelleg} nap={huzhatoNap}>{belso}</HuzhatoJegy>
    : <li className="w-56 shrink-0">{belso}</li>;
}

const HONAP = ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"];

function Szam({ cim, ertek, title, szin }: { cim: string; ertek: string; title: string; szin?: string }) {
  return (
    <span className="whitespace-nowrap" title={title}><span className="text-muted-foreground">{cim}</span> <b className="text-[15px] font-semibold tabular-nums" style={szin ? { color: szin } : undefined}>{ertek}</b></span>
  );
}

/** A hónap számai EGY vékony sorban (2026-12-03, Zoltán: az 5 csempe helyett) — a részletek az egér alatt. */
function HaviSav({ adat, szerkesztheto }: { adat: KocsiSinekAdat; szerkesztheto: boolean }) {
  const h = adat.havi;
  const ber = h.berFt + h.berEurFt;
  const napSzazalek = Math.round((h.napMa / h.napokSzama) * 100);
  const elo = h.elozoSzazalek == null ? "nincs előző havi adat" : `előző hó ${h.napMa}-ig: ${h.elozoSzazalek >= 0 ? "+" : ""}${h.elozoSzazalek}%`;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-card px-4 py-1.5 text-[13px] shadow-[var(--shadow-card)]">
      <span className="whitespace-nowrap"><b className="text-[15px] font-semibold capitalize">{HONAP[h.ho - 1]}</b> <span className="text-muted-foreground">{h.napMa} / {h.napokSzama} nap</span></span>
      <div className="relative h-1.5 min-w-24 flex-1 rounded-full bg-muted" title={`A hónap ${napSzazalek}%-a telt el${h.celSzazalek != null ? `, a bevétel a cél ${h.celSzazalek}%-a` : ""}`}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--f2-blue)]" style={{ width: `${napSzazalek}%` }} />
        {h.celSzazalek != null ? <div className="absolute -top-1 h-3.5 w-0.5 bg-foreground" style={{ left: `${Math.min(100, h.celSzazalek)}%` }} /> : null}
      </div>
      <Szam cim="Bevétel" ertek={eFt(ber)} szin="var(--f2-mint)" title={`Bér: ${h.berDb} fuvar${h.berEur ? ` · ebből ${Math.round(h.berEur).toLocaleString("hu-HU")} EUR${h.berElozetesEur ? " (részben előzetes árf.)" : ""}` : ""}`} />
      <Szam cim="Számlázatlan" ertek={eFt(h.szamlazatlanFt)} title="Lerakott, de még nem számlázott bérfuvarok" />
      <Szam cim="Saját" ertek={eFt(h.sajatBelsoFt)} title={`Saját fuvar, belső díj: ${h.sajatDb} fuvar · ${Math.round(h.sajatKm).toLocaleString("hu-HU")} rakott km${h.atlagFtKm ? ` × ${Math.round(h.atlagFtKm)} Ft` : ""}`} />
      <Szam cim="Kiadás" ertek={eFt(h.kiadasFt)} title={h.kiadasFt == null ? "Még nincs beírva — ✎ kiadás · cél" : "Havi kiadás: egy összeg, te írod be"} />
      <Szam cim="Eredmény" ertek={h.eredmenyFt == null ? "—" : `${h.eredmenyFt >= 0 ? "+" : ""}${eFt(h.eredmenyFt)}`} title={h.eredmenyFt == null ? "Kiadás nélkül nem számolható" : `${HONAP[h.ho - 1]} ${h.napMa}-ig · bér + belső díj − kiadás`} />
      {h.celSzazalek != null || h.elozoSzazalek != null ? (
        <Szam cim="Hol tartunk" ertek={`${h.celSzazalek == null ? "" : `${h.celSzazalek}%`}${h.celSzazalek != null && h.elozoSzazalek != null ? " · " : ""}${h.elozoSzazalek == null ? "" : `${h.elozoSzazalek >= 0 ? "+" : ""}${h.elozoSzazalek}%`}`} title={`${h.celFt ? `cél ${eFt(h.celFt)}` : "nincs havi cél"} · ${elo}`} />
      ) : null}
      {szerkesztheto ? <HaviSzerkeszto ev={h.ev} ho={h.ho} kiadasFt={adat.beallitas.kiadasFt} celFt={adat.beallitas.celFt} /> : null}
    </div>
  );
}

// A Kocsik lap mintájára (2026-12-05): szögletes sáv erős kocsiszínnel, árnyék és szegély nélkül; a kocsikártya a sáv széléig ér.
const SOR = "p-2 bg-[color-mix(in_srgb,var(--kc)_20%,white)]";
const FEJ = "-my-2 -ml-2 flex w-56 shrink-0 flex-col overflow-hidden border-r-4 border-[var(--kl)] text-white";

/** A sor fejléce: ugyanaz a kocsikártya, mint a Kocsik lapon — a sofőr nagyban, a rendszám kicsiben, mellette a havi bevétel. */
function SorFejlec({ nev, alatta, ertek, ertekAlatta, csik }: { nev: string; alatta: string; ertek?: string; ertekAlatta?: string; csik?: [string, string][] }) {
  return (
    <div className={FEJ}>
      <div className="flex flex-1">
        <div className={cn("flex min-w-0 flex-col justify-center gap-0.5 bg-[linear-gradient(180deg,var(--kc),color-mix(in_srgb,var(--kc)_62%,black))] px-2.5 py-2", ertekAlatta ? "w-[46%]" : "flex-1")}>
          <b className="truncate text-[17px] font-extrabold leading-tight tracking-tight [text-shadow:0_1px_3px_rgba(0,0,0,.55)]">{nev}</b>
          <span className="truncate text-xs font-semibold opacity-90">{alatta}</span>
        </div>
        {ertekAlatta ? (
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 bg-[linear-gradient(160deg,#1c2c3c,#0d1b24)] px-2.5 py-2">
            {ertek ? <b className="truncate text-[17px] leading-tight text-[var(--kl)]">{ertek}</b> : null}
            <span className="text-xs leading-tight">{ertekAlatta}</span>
          </div>
        ) : null}
      </div>
      {csik ? (
        <div className="flex items-baseline justify-between gap-2 whitespace-nowrap border-t border-white/15 bg-[#0d1b24] px-2.5 pb-1 pt-0.5 text-[13px] tabular-nums">
          {csik.map(([c, e]) => <span key={c}><span className="opacity-85">{c}</span> <b className="text-[15px]">{e}</b></span>)}
        </div>
      ) : null}
    </div>
  );
}

function SinSor({ sin, sorszam, szuro, szerkesztheto, szamlazhat }: { sin: Sin; sorszam: number; szuro: MunkaasztalSzuro; szerkesztheto: boolean; szamlazhat: boolean }) {
  const h = sin.havi;
  const szin = OSZLOP_SZIN[sorszam % OSZLOP_SZIN.length];
  const vanSofor = !!sin.sofor && sin.sofor !== "—";
  return (
    <SinCel kod={sin.kod} engedett={szerkesztheto} className={SOR} style={{ "--kc": szin.c, "--kl": szin.l } as CSSProperties}>
      <div className="flex items-stretch gap-2.5">
        <SorFejlec
          nev={vanSofor ? sin.sofor : sin.cimke}
          alatta={vanSofor ? sin.kod : sin.varakozo ? "még nem dolgozik" : "sofőr: —"}
          ertek={h ? eFt(h.berFt) : undefined}
          ertekAlatta={h ? `havi bevétel · bér ${h.berDb} · saját ${h.sajatDb}` : "e hónapban még nincs fuvar"}
          csik={[["km", h ? Math.round(h.km).toLocaleString("hu-HU") : "—"], ["Ft/km", h?.ftKm ? Math.round(h.ftKm).toLocaleString("hu-HU") : "—"], ["nyitott", String(sin.jegyek.length)]]}
        />
        <ul className="flex min-w-0 flex-1 items-start gap-2 overflow-x-auto py-0.5">
          {sin.jegyek.map((j) => <JegyKartya key={j.sor.id} j={j} szuro={szuro} szerkesztheto={szerkesztheto} szamlazhat={szamlazhat} />)}
          {szerkesztheto ? (
            <li className="w-28 shrink-0 self-stretch">
              <Link href={`${munkaasztalLink(szuro, { uj: true, reszlet: undefined })}&kocsi=${encodeURIComponent(sin.kod)}`} scroll={false}
                className="flex h-full min-h-[68px] items-center justify-center rounded-lg border-2 border-dashed border-[#1d7a2a]/40 text-xs font-semibold text-[#1d7a2a] hover:bg-[#e3f6e4]">
                + saját fuvar
              </Link>
            </li>
          ) : null}
        </ul>
      </div>
    </SinCel>
  );
}

export function KocsiSinek({ adat, szuro, szerkesztheto, szamlazhat = false, kereso, fejlecJobb }: {
  /** Elszámolási jog: a Számlázási segéd beírhatja-e a számlaszámot. */
  szamlazhat?: boolean;
  adat: KocsiSinekAdat;
  szuro: MunkaasztalSzuro;
  szerkesztheto: boolean;
  kereso: React.ReactNode;
  /** Frissítés gomb (szerver oldalon összerakva). */
  fejlecJobb?: React.ReactNode;
}) {
  const talca = [...adat.talca, ...adat.kocsiNelkul];
  // Mindent 4 kocsira tervezünk (Zoltán, 2026-12-03): a hiányzó kocsik helye üres sorként látszik.
  const helykitoltok = Math.max(0, 4 - adat.sinek.length);
  return (
    <div className="flex flex-col gap-3">
      {/* Egy sor (2026-12-07): nézetkapcsoló + kereső balra, ikonos frissítés és a Kocsik lappal egyező „＋ Saját fuvar” jobbra. */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{kereso}</div>
        {fejlecJobb}
        {szerkesztheto ? <Link href={munkaasztalLink(szuro, { uj: true, reszlet: undefined })} scroll={false} className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[var(--glow-primary)] [background-image:var(--grad-primary)] hover:brightness-110">＋ Saját fuvar</Link> : null}
      </div>
      <HaviSav adat={adat} szerkesztheto={szerkesztheto} />
      {/* A sávok között 2 px, mint a Kocsik lap oszlopai között. */}
      <div className="flex flex-col gap-0.5">
      {/* Az Elvinni való nem kocsi: semleges palaszürke, hogy ne keveredjen a kocsik színeivel (2026-12-05). */}
      <section className={SOR} style={{ "--kc": "#5b6b7f", "--kl": "#c3ccd8" } as CSSProperties} aria-label="Elvinni való">
        <div className="flex items-stretch gap-2.5">
          <SorFejlec nev="Elvinni való" alatta={`kocsira vár · ${talca.length}`} />
          {talca.length === 0 ? <p className="flex-1 self-center rounded-lg border border-dashed border-[var(--f2-amb)]/40 bg-white/60 py-2.5 text-center text-[13px] text-muted-foreground">Nincs kocsira váró fuvar.</p> : (
            <ul className="flex min-w-0 flex-1 items-start gap-2 overflow-x-auto py-0.5" title="Fogd meg a jegyet, és húzd a kocsi sorára">
              {talca.map((j) => <JegyKartya key={j.sor.id} j={j} szuro={szuro} huzhatoNap={j.sor.felrakas_nap ?? j.sor.legkorabban ?? adat.ma} szerkesztheto={szerkesztheto} />)}
            </ul>
          )}
        </div>
      </section>
      {adat.sinek.map((s, i) => <SinSor key={s.kod} sin={s} sorszam={i} szuro={szuro} szerkesztheto={szerkesztheto} szamlazhat={szamlazhat} />)}
      {Array.from({ length: helykitoltok }, (_, i) => {
        const szin = OSZLOP_SZIN[(adat.sinek.length + i) % OSZLOP_SZIN.length];
        return (
          <section key={`hely${i}`} className={SOR} style={{ "--kc": szin.c, "--kl": szin.l } as CSSProperties} aria-label={`${adat.sinek.length + i + 1}. kocsi`}>
            <div className="flex items-stretch gap-2.5">
              <SorFejlec nev={`${adat.sinek.length + i + 1}. kocsi`} alatta="beérkezés alatt" />
              <p className="flex-1 self-center rounded-lg border border-dashed border-[color-mix(in_srgb,var(--kc)_55%,white)] bg-white/60 py-2.5 text-center text-[13px] text-muted-foreground">Még nincs beállítva.</p>
            </div>
          </section>
        );
      })}
      </div>
      <p className="text-xs text-muted-foreground">
        Pecsétek: {PECSET_NEVEK.join(" · ")} (saját fuvarnál az első három). A jegy a számla pecsétje után lekerül a sorról.
      </p>
    </div>
  );
}

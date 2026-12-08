"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { javaslatok, type KeresoIndex } from "@/lib/fuvarozas2/munkaasztal";
import { celAktivKulcs, celFuvarbol, celJavaslatbol, celKulcs, celLekeres, cegOsszesito, fopenznem, telHref, viszonylatCsoportok, type AdatlapCel, type CsoportMegbizas, type InfoMegbizas, type ViszonylatCsoport } from "@/lib/fuvarozas2/partner-info";
import type { Partner } from "@/lib/fuvarozas2/partnerek";

// Megbízások kereső → partner info-panel (Budaházi Zoltán, 2026-12-07,
// „05 · Sötét fejsáv”): balra a kereső találatai, középen a megbízó cég
// (sötét fejsáv, kapcsolattartók hívható és másolható számmal, mutatók),
// jobbra az eddigi megbízások viszonylat + díj szerint összevonva, „N×”
// jelöléssel; a #szám az eredeti megbízást nyitja. Üveghatás: áttetsző
// panelek elmosott háttérrel, az új (Apple HIG) kék kiemeléssel.
// Este: „mindenre ez a részletes adatlap jöjjön be” — cég (partner nélkül is),
// fuvar és szám (a megbízója, a megbízás kiemelve), város és kocsi (a
// megbízásai cégenként).

type InfoPartner = Pick<Partner, "id" | "nev" | "nevvaltozatok" | "adoszam" | "szekhely" | "szamlazasi_email" | "fizetesi_hatarido_nap" | "kapcsolatok" | "forgalom" | "kmDij" | "rakodasFelrako" | "rakodasLerako" | "fizetesNap" | "nyitottSzamla" | "megbizas_db" | "utolso_megbizas" | "megjegyzes">;

const UVEG = "border border-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,.7),0_10px_30px_rgba(10,20,40,.18)] backdrop-blur-xl backdrop-saturate-[1.8]";
const CIMKE = "text-[10.5px] font-extrabold uppercase tracking-[.05em] text-[#5d6876]";
const DB_SZIN = ["#0A84FF", "#AF52DE"];

const szam = (n: number) => Math.round(n).toLocaleString("hu-HU");
const jel = (p: string) => (p === "EUR" ? "€" : p);
const penz = (n: number, p: string) => (p === "Ft" ? `${szam(n)} Ft` : `${n.toLocaleString("hu-HU", { maximumFractionDigits: 2 })} ${jel(p)}`);
const kmDij = (n: number, p: string) => `${p === "Ft" ? szam(n) : n.toLocaleString("hu-HU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${jel(p)}/km`;
const nap = (iso: string | null | undefined) => (iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}.` : "—");
const rovidPenz = (n: number, p: string) => (p === "Ft" && n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("hu-HU", { maximumFractionDigits: 1 })} M Ft` : p === "Ft" && n >= 10_000 ? `${szam(n / 1000)} e Ft` : penz(n, p));

function DbJel({ n }: { n: number }) {
  if (n < 2) return null;
  return <span className="inline-block rounded-full px-[7px] py-px text-[11px] font-extrabold text-white" style={{ background: DB_SZIN[Math.min(n, 3) - 2] }}>{n}×</span>;
}

/** Vágólapra: előbb a Clipboard API, ha a böngésző nem engedi, a régi kijelölős másolás. */
async function vagolapra(szoveg: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(szoveg);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = szoveg;
    t.setAttribute("readonly", "");
    t.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

function Masol({ szoveg, cimke, children, className }: { szoveg: string; cimke: string; children?: React.ReactNode; className?: string }) {
  const [kesz, setKesz] = useState<"ok" | "hiba" | null>(null);
  return (
    <button
      type="button"
      title={`${cimke} másolása`}
      aria-label={`${cimke} másolása`}
      onClick={() => { void vagolapra(szoveg).then((ok) => { setKesz(ok ? "ok" : "hiba"); setTimeout(() => setKesz(null), 1400); }); }}
      className={className ?? "inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full border border-white/65 bg-white/60 px-2 text-[12px] text-[#14202c] hover:bg-white"}
    >
      {kesz === "ok" ? "✓ másolva" : kesz === "hiba" ? "! nem sikerült" : children ?? "⧉"}
    </button>
  );
}

function Kpi({ cim, ertek, al, szin }: { cim: string; ertek: string; al?: string; szin: string }) {
  return (
    <div className={`rounded-[14px] bg-white/55 px-2.5 py-2 ${UVEG}`}>
      <div className={CIMKE}>{cim}</div>
      <div className="text-lg font-extrabold leading-tight" style={{ color: szin }}>{ertek}</div>
      {al ? <div className="text-[10.5px] text-[#5d6876]">{al}</div> : null}
    </div>
  );
}

type Valasz =
  | { tipus: "partner"; partner: InfoPartner; megbizasok: InfoMegbizas[] }
  | { tipus: "csoport"; megbizasok: CsoportMegbizas[] };

const BALGOMB = "flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-left text-[12.5px]";
const AKTIV = "font-extrabold text-white shadow-[var(--glow-primary)] [background-image:var(--grad-primary)]";

export function PartnerInfoPanel({ cel, index, kezdoKereses, onValt, onBezar }: {
  cel: AdatlapCel;
  index: KeresoIndex;
  kezdoKereses: string;
  onValt: (cel: AdatlapCel) => void;
  onBezar: () => void;
}) {
  const kulcs = celKulcs(cel);
  const aktivKulcs = celAktivKulcs(cel);
  const [adat, setAdat] = useState<{ kulcs: string; valasz?: Valasz; hiba?: string } | null>(null);
  const [q, setQ] = useState(kezdoKereses);
  const [szuro, setSzuro] = useState<{ kulcs: string; v: string } | null>(null);

  useEffect(() => {
    let el = true;
    fetch(celLekeres(cel))
      .then(async (r) => { const j = await r.json(); if (el) setAdat(r.ok ? { kulcs, valasz: j } : { kulcs, hiba: j.hiba ?? "Nem sikerült betölteni." }); })
      .catch(() => { if (el) setAdat({ kulcs, hiba: "Nem sikerült betölteni." }); });
    return () => { el = false; };
    // A cél tartalmát a kulcs írja le; a cel objektum minden váltáskor új.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kulcs]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onBezar(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onBezar]);

  const betoltve = adat && adat.kulcs === kulcs ? adat : null;
  const toltes = !betoltve;
  const hiba = betoltve?.hiba ?? null;
  const valasz = betoltve?.valasz;
  const partner = valasz?.tipus === "partner" ? valasz.partner : null;
  const csoportMod = valasz?.tipus === "csoport";
  const megbizasok = useMemo<(InfoMegbizas & Partial<CsoportMegbizas>)[]>(() => valasz?.megbizasok ?? [], [valasz]);
  // Város / kocsi / név szerinti adatlapon a cég is a csoportkulcs része.
  const csoportok = useMemo(() => viszonylatCsoportok(csoportMod ? megbizasok.map((m) => ({ ...m, ceg: m.ceg ?? "?" })) : megbizasok), [megbizasok, csoportMod]);
  const aktivSzuro = szuro && szuro.kulcs === kulcs ? szuro.v : null;
  const lathato = aktivSzuro ? csoportok.filter((c) => `${c.felrako} → ${c.lerako}` === aktivSzuro) : csoportok;
  const talalat = useMemo(() => javaslatok(index, q), [index, q]);
  const viszonylatok = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of csoportok) m.set(`${c.felrako} → ${c.lerako}`, (m.get(`${c.felrako} → ${c.lerako}`) ?? 0) + c.megbizasok.length);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [csoportok]);
  const cegek = useMemo(() => (csoportMod ? cegOsszesito(megbizasok.map((m) => ({ partner_id: m.partner_id ?? null, ceg: m.ceg ?? "?" }))) : []), [megbizasok, csoportMod]);
  const kiemelt = cel.tipus === "partner" || cel.tipus === "nev" ? cel.kiemelt : undefined;

  // A kiemelt megbízás (fuvar- / szám-javaslatból) a táblában középre görgetve.
  useEffect(() => {
    if (kiemelt && valasz) document.getElementById(`adatlap-m-${kiemelt}`)?.scrollIntoView({ block: "center" });
  }, [kiemelt, valasz]);

  // A mutatók a fő pénznemben (2026-12-07: a Duvenbeck euróban fizet, a forgalma forintban „—” volt).
  const fo = fopenznem(megbizasok);
  const dijas = megbizasok.filter((m) => m.fuvardij && (m.penznem || "Ft") === fo && m.jelleg !== "sajat");
  const forgalom = partner
    ? partner.forgalom.find((f) => f.penznem === fo) ?? partner.forgalom[0]
    : dijas.length ? { penznem: fo, osszeg: dijas.reduce((a, m) => a + (m.fuvardij ?? 0), 0) } : undefined;
  const nyitott = partner?.nyitottSzamla.find((s) => s.penznem === fo) ?? partner?.nyitottSzamla[0];
  const kmAlap = dijas.filter((m) => m.rakott_km && m.rakott_km > 0);
  const km = partner
    ? partner.kmDij.find((k) => k.penznem === fo) ?? partner.kmDij[0]
    : kmAlap.length ? { penznem: fo, perKm: kmAlap.reduce((a, m) => a + (m.fuvardij ?? 0), 0) / kmAlap.reduce((a, m) => a + (m.rakott_km ?? 0), 0), munka: kmAlap.length } : undefined;
  const utolso = megbizasok.reduce<string | null>((a, m) => (m.datum && (!a || m.datum > a) ? m.datum : a), null);

  const cim = partner?.nev ?? (cel.tipus === "varos" || cel.tipus === "nev" ? cel.nev : cel.tipus === "kocsi" ? cel.cimke : toltes ? "Betöltés…" : "—");
  const alcim = partner ? partner.szekhely : cel.tipus === "varos" ? "város · az itt fel- vagy lerakott megbízások" : cel.tipus === "kocsi" ? "kocsi · a megbízásai" : cel.tipus === "nev" && csoportMod ? "nincs partnerhez rendelve · a névre szóló megbízások" : null;

  // Bal oszlop: a kereső találatai — bármelyikre kattintva az adatlapja jön.
  const balElem = (c: AdatlapCel | null, k: string, tartalom: React.ReactNode, href?: string) => {
    const aktiv = c != null && celAktivKulcs(c) === aktivKulcs;
    if (!c) return href ? <Link key={k} href={href} onClick={onBezar} className={`${BALGOMB} hover:bg-white/70`}>{tartalom}</Link> : null;
    return (
      <button key={k} type="button" onClick={() => onValt(c)} aria-current={aktiv || undefined} className={`${BALGOMB} ${aktiv ? AKTIV : "hover:bg-white/70"}`}>
        {tartalom}
      </button>
    );
  };
  const balCsoportok = talalat.csoportok.filter((cs) => cs.cim !== "Hónap");

  // Portálon a body-ba: a fejléc elmosott/áttetsző szülői ne vágják le a fix réteget.
  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${cim} – adatlap`}>
      <div className="absolute inset-0 bg-[rgba(20,40,70,.2)] backdrop-blur-[6px]" onClick={onBezar} />
      <div className={`absolute bottom-5 left-[100px] right-5 top-9 grid grid-cols-[250px_330px_minmax(0,1fr)] gap-3 rounded-[18px] bg-white/30 p-3 text-[#14202c] ${UVEG}`}>
        {/* Bal: kereső találatai */}
        <div className={`flex min-h-0 flex-col overflow-y-auto rounded-[18px] bg-white/50 p-2.5 ${UVEG}`}>
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3 top-[7px] text-base leading-none text-[#5d6876]">⌕</span>
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore=""
              data-lpignore="true"
              data-form-type="other"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              placeholder="Másik keresés…"
              aria-label="Keresés a megbízásokban"
              className="h-9 w-full rounded-full border border-white/65 bg-white/60 pl-8 pr-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
          {balCsoportok.map((cs) => (
            <div key={cs.cim} className="flex flex-col">
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3`}>{cs.cim}</div>
              {cs.elemek.map((e) => balElem(celJavaslatbol(index, cs.cim, e), `${cs.cim}:${e.q}`, <span className="min-w-0 flex-1 truncate">{e.cimke}</span>, `/fuvarozas2/megbizasok?q=${encodeURIComponent(e.q)}`))}
            </div>
          ))}
          {talalat.fuvarok.length ? (
            <>
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3`}>Megbízás</div>
              {talalat.fuvarok.map((f) => balElem(
                celFuvarbol(f),
                `f${f.id}`,
                <span className="min-w-0 flex-1 truncate text-[12px]"><b>#{f.id}</b> · {f.ut}</span>,
                `/fuvarozas2/megbizasok?reszlet=${f.id}`,
              ))}
            </>
          ) : null}
          {viszonylatok.length ? (
            <>
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3 flex`}>Viszonylat{aktivSzuro ? <button type="button" onClick={() => setSzuro(null)} className="ml-auto font-bold normal-case tracking-normal text-primary">mind</button> : null}</div>
              {viszonylatok.map(([v, n]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSzuro(aktivSzuro === v ? null : { kulcs, v })}
                  aria-pressed={aktivSzuro === v}
                  className={`${BALGOMB} ${aktivSzuro === v ? "bg-white font-bold" : "hover:bg-white/70"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{v}</span>
                  <DbJel n={n} />
                </button>
              ))}
            </>
          ) : null}
        </div>

        {/* Közép: a cég / város / kocsi */}
        <div className={`min-h-0 overflow-y-auto rounded-[18px] bg-white/60 p-3 ${UVEG}`}>
          <div className="-m-3 mb-2.5 rounded-t-[18px] border-b-[3px] border-[#0A84FF] bg-gradient-to-br from-[#1c2c3c] to-[#0d1b24] p-3 text-white">
            <div className="text-[19px] font-extrabold leading-tight">{cim}</div>
            {alcim ? <div className="text-xs opacity-75">{alcim}</div> : null}
            {partner?.adoszam ? <div className="mt-0.5 flex items-center gap-1.5 text-xs opacity-75">adószám: {partner.adoszam} <Masol szoveg={partner.adoszam} cimke="Adószám" className="text-white/80 hover:text-white" /></div> : null}
          </div>
          {hiba ? <p className="text-sm text-destructive">{hiba}</p> : null}
          {partner ? (
            <>
              {partner.nevvaltozatok.length ? <div className="mb-2 text-[11.5px] text-[#5d6876]">más néven: {partner.nevvaltozatok.slice(0, 3).join(" · ")}</div> : null}
              <div className={CIMKE}>Kapcsolattartók</div>
              {partner.kapcsolatok.length ? partner.kapcsolatok.slice(0, 6).map((k, i) => (
                <div key={i} className={`mt-1.5 rounded-[14px] bg-white/50 px-2.5 py-2 ${UVEG}`}>
                  <b className="text-[13.5px]">{k.nev ?? k.email ?? "—"}</b>
                  {k.levelDb ? <span className="ml-1 text-[11px] text-[#5d6876]">{k.levelDb} levél</span> : null}
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {k.telefon ? (
                      <>
                        <a href={telHref(k.telefon)} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-gradient-to-b from-[#34c759] to-[#1f9d45] px-3 text-[12.5px] font-bold text-white shadow-[0_2px_8px_rgba(31,157,69,.35)]">☎ {k.telefon}</a>
                        <Masol szoveg={k.telefon} cimke="Telefonszám" />
                      </>
                    ) : null}
                    {k.email ? <Masol szoveg={k.email} cimke="E-mail-cím"><span className="max-w-[170px] truncate">✉ {k.email}</span></Masol> : null}
                  </div>
                </div>
              )) : <p className="mt-1 text-xs text-[#5d6876]">Nincs rögzített kapcsolattartó.</p>}
              {partner.szamlazasi_email ? (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-[#5d6876]">számla-e-mail: <b className="truncate text-[#14202c]">{partner.szamlazasi_email}</b> <Masol szoveg={partner.szamlazasi_email} cimke="Számla-e-mail" /></div>
              ) : null}
            </>
          ) : null}
          {valasz ? (
            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              <Kpi cim="Munkák" ertek={szam(partner ? partner.megbizas_db : megbizasok.length)} al={`utolsó ${nap(partner ? partner.utolso_megbizas : utolso)}`} szin="#0A84FF" />
              <Kpi cim="Forgalom" ertek={forgalom ? rovidPenz(forgalom.osszeg, forgalom.penznem) : "—"} al={forgalom && dijas.length && forgalom.penznem === fo ? `átl. ${rovidPenz(forgalom.osszeg / dijas.length, fo)} / munka` : undefined} szin="#1f9d45" />
              <Kpi cim="Átlag km-díj" ertek={km ? kmDij(km.perKm, km.penznem) : "—"} al={km ? `${km.munka} munkából` : undefined} szin="#AF52DE" />
              {partner ? (
                <>
                  <Kpi cim="Fizetési nap" ertek={partner.fizetesNap ? szam(partner.fizetesNap.atlag) : "—"} al={`tényleges${partner.fizetesi_hatarido_nap ? ` · szerződés ${partner.fizetesi_hatarido_nap}` : ""}`} szin="#d99a14" />
                  <Kpi cim="Nyitott számla" ertek={nyitott ? szam(nyitott.db) : "0"} al={nyitott ? `${penz(nyitott.osszeg, nyitott.penznem)}${nyitott.lejart ? ` · ${nyitott.lejart} lejárt` : ""}` : undefined} szin={nyitott?.lejart ? "#d83a3a" : "#14202c"} />
                  <Kpi cim="Rakodási idő" ertek={partner.rakodasFelrako || partner.rakodasLerako ? `${partner.rakodasFelrako?.perc ?? "—"} / ${partner.rakodasLerako?.perc ?? "—"} p` : "—"} al="felrakó / lerakó" szin="#0e6b74" />
                </>
              ) : (
                <Kpi cim="Bér / saját" ertek={`${megbizasok.filter((m) => m.jelleg !== "sajat").length} / ${megbizasok.filter((m) => m.jelleg === "sajat").length}`} al="megbízás" szin="#0e6b74" />
              )}
            </div>
          ) : null}
          {partner?.megjegyzes ? <p className="mt-2 rounded-[12px] bg-white/50 px-2.5 py-1.5 text-xs">{partner.megjegyzes}</p> : null}
          {cegek.length > 1 || (cegek.length === 1 && cel.tipus !== "nev") ? (
            <>
              <div className={`${CIMKE} mt-3`}>Cégek</div>
              {cegek.map((c) => c.ceg === "?" ? (
                <div key="?" className={`mt-1 flex items-center gap-2 rounded-[12px] bg-white/30 px-2.5 py-1.5 text-[13px] text-[#5d6876] ${UVEG}`}>
                  <span className="min-w-0 flex-1 truncate">nincs megadva cég</span>
                  <DbJel n={c.db} />
                </div>
              ) : (
                <button
                  key={`${c.partner_id ?? ""}:${c.ceg}`}
                  type="button"
                  onClick={() => onValt(c.partner_id ? { tipus: "partner", id: c.partner_id } : { tipus: "nev", nev: c.ceg })}
                  className={`mt-1 flex w-full items-center gap-2 rounded-[12px] bg-white/50 px-2.5 py-1.5 text-left text-[13px] hover:bg-white ${UVEG}`}
                >
                  <b className="min-w-0 flex-1 truncate">{c.ceg}</b>
                  <DbJel n={c.db} />
                  <span className="shrink-0 text-[11px] font-semibold text-primary">adatlap ›</span>
                </button>
              ))}
            </>
          ) : null}
          {partner ? <Link href="/fuvarozas2/partnerek" onClick={onBezar} className="mt-2 inline-block text-xs font-semibold text-primary">Partnerek oldal →</Link> : null}
        </div>

        {/* Jobb: eddigi megbízások */}
        <div className={`flex min-h-0 flex-col rounded-[18px] bg-white/50 p-3 ${UVEG}`}>
          <div className="mb-1.5 flex items-center gap-2">
            <b className="text-sm">{partner ? "Eddigi megbízások" : "Megbízások"}</b>
            <span className="text-xs text-[#5d6876]">
              {toltes ? "betöltés…" : `${megbizasok.length} db · ${csoportok.length} különböző ${csoportMod ? "cég/" : ""}viszonylat/díj · azonosak összevonva`}
              {aktivSzuro ? ` · szűrve: ${aktivSzuro}` : ""}
            </span>
            <button type="button" onClick={onBezar} aria-label="Bezárás" className="ml-auto grid size-8 place-items-center rounded-full text-lg text-[#5d6876] hover:bg-white/70">✕</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full border-separate border-spacing-y-[3px] text-[12.5px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-[.04em] text-[#5d6876]">
                  {csoportMod ? <th className="px-2 font-bold">Cég</th> : null}
                  <th className="px-2 font-bold">Viszonylat</th>
                  <th />
                  <th className="pr-2 text-right font-bold">Díj</th>
                  <th className="pr-2 text-right font-bold">km</th>
                  <th className="pr-2 text-right font-bold">{fo === "Ft" ? "Ft" : jel(fo)}/km</th>
                  <th className="pr-2 font-bold">Utolsó</th>
                  <th className="font-bold">Megbízások</th>
                </tr>
              </thead>
              <tbody>
                {lathato.map((c: ViszonylatCsoport) => {
                  const benne = kiemelt != null && c.megbizasok.some((m) => m.id === kiemelt);
                  return (
                    <tr key={c.kulcs} className={benne ? "bg-white outline outline-2 -outline-offset-2 outline-[#0A84FF]" : "bg-white/55"}>
                      {csoportMod ? <td className="max-w-[180px] truncate rounded-l-lg px-2 py-1.5 font-semibold" title={c.ceg}>{c.ceg === "?" ? <span className="font-normal text-[#5d6876]">nincs megadva</span> : c.ceg}</td> : null}
                      <td className={`${csoportMod ? "" : "rounded-l-lg "}px-2 py-1.5 font-bold`} title={c.cim}>{c.felrako} → {c.lerako}</td>
                      <td><DbJel n={c.megbizasok.length} /></td>
                      <td className="whitespace-nowrap pr-2 text-right font-extrabold tabular-nums">{c.fuvardij != null ? penz(c.fuvardij, c.penznem) : "—"}</td>
                      <td className="pr-2 text-right tabular-nums">{c.km ?? "—"}</td>
                      <td className="pr-2 text-right tabular-nums text-[#5d6876]" title={c.perKm != null ? kmDij(c.perKm, c.penznem) : undefined}>{c.perKm != null ? (c.penznem === "Ft" ? szam(c.perKm) : c.perKm.toLocaleString("hu-HU", { minimumFractionDigits: 2 })) : "—"}</td>
                      <td className="whitespace-nowrap pr-2 text-[#5d6876]">{nap(c.utolso)}</td>
                      <td className="rounded-r-lg py-1">
                        {c.megbizasok.map((m) => (
                          <Link
                            key={m.id}
                            id={`adatlap-m-${m.id}`}
                            href={`/fuvarozas2/megbizasok?reszlet=${m.id}`}
                            onClick={onBezar}
                            title={`${m.datum ?? ""}${m.szamla_szam ? ` · ${m.szamla_szam}` : ""}${m.fizetve ? " · fizetve" : m.szamla_szam && m.fizetve === false ? " · nyitott" : ""}`}
                            className={m.id === kiemelt
                              ? "mr-0.5 inline-block rounded-full px-[7px] py-px text-[11px] font-bold text-white shadow-[var(--glow-primary)] [background-image:var(--grad-primary)]"
                              : "mr-0.5 inline-block rounded-full bg-[rgba(10,132,255,.14)] px-[7px] py-px text-[11px] font-bold text-[#0060DF] hover:bg-[rgba(10,132,255,.25)]"}
                          >
                            #{m.id}
                          </Link>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!toltes && !megbizasok.length && !hiba ? <p className="px-2 text-sm text-[#5d6876]">Nincs hozzá megbízás.</p> : null}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

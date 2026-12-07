"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { javaslatok, type KeresoIndex } from "@/lib/fuvarozas2/munkaasztal";
import { fopenznem, telHref, viszonylatCsoportok, type InfoMegbizas, type ViszonylatCsoport } from "@/lib/fuvarozas2/partner-info";
import type { Partner } from "@/lib/fuvarozas2/partnerek";

// Megbízások kereső → partner info-panel (Budaházi Zoltán, 2026-12-07,
// „05 · Sötét fejsáv”): balra a kereső találatai, középen a megbízó cég
// (sötét fejsáv, kapcsolattartók hívható és másolható számmal, mutatók),
// jobbra az eddigi megbízások viszonylat + díj szerint összevonva, „N×”
// jelöléssel; a #szám az eredeti megbízást nyitja. Üveghatás: áttetsző
// panelek elmosott háttérrel, az új (Apple HIG) kék kiemeléssel.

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

export function PartnerInfoPanel({ partnerId, index, kezdoKereses, onValt, onBezar }: {
  partnerId: string;
  index: KeresoIndex;
  kezdoKereses: string;
  onValt: (partnerId: string) => void;
  onBezar: () => void;
}) {
  const [adat, setAdat] = useState<{ id: string; partner: InfoPartner; megbizasok: InfoMegbizas[] } | { id: string; hiba: string } | null>(null);
  const [q, setQ] = useState(kezdoKereses);
  const [szuro, setSzuro] = useState<string | null>(null);

  useEffect(() => {
    let el = true;
    fetch(`/api/fuvarozas2/partner-info?id=${encodeURIComponent(partnerId)}`)
      .then(async (r) => { const j = await r.json(); if (el) setAdat(r.ok ? { id: partnerId, ...j } : { id: partnerId, hiba: j.hiba ?? "Nem sikerült betölteni." }); })
      .catch(() => { if (el) setAdat({ id: partnerId, hiba: "Nem sikerült betölteni." }); });
    return () => { el = false; };
  }, [partnerId]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onBezar(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onBezar]);

  const betoltve = adat && adat.id === partnerId ? adat : null;
  const toltes = !betoltve;
  const hiba = betoltve && "hiba" in betoltve ? betoltve.hiba : null;
  const partner = betoltve && "partner" in betoltve ? betoltve.partner : null;
  const megbizasok = useMemo(() => (betoltve && "megbizasok" in betoltve ? betoltve.megbizasok : []), [betoltve]);
  const csoportok = useMemo(() => viszonylatCsoportok(megbizasok), [megbizasok]);
  const lathato = szuro ? csoportok.filter((c) => `${c.felrako} → ${c.lerako}` === szuro) : csoportok;
  const talalat = useMemo(() => javaslatok(index, q), [index, q]);
  const cegek = talalat.csoportok.find((c) => c.cim === "Cég")?.elemek.filter((e) => e.partnerId) ?? [];
  const viszonylatok = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of csoportok) m.set(`${c.felrako} → ${c.lerako}`, (m.get(`${c.felrako} → ${c.lerako}`) ?? 0) + c.megbizasok.length);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [csoportok]);

  // A mutatók a partner fő pénznemében (2026-12-07: a Duvenbeck euróban fizet, a forgalma forintban „—” volt).
  const fo = fopenznem(megbizasok);
  const dijas = megbizasok.filter((m) => m.fuvardij && (m.penznem || "Ft") === fo);
  const forgalom = partner?.forgalom.find((f) => f.penznem === fo) ?? partner?.forgalom[0];
  const nyitott = partner?.nyitottSzamla.find((s) => s.penznem === fo) ?? partner?.nyitottSzamla[0];
  const km = partner?.kmDij.find((k) => k.penznem === fo) ?? partner?.kmDij[0];

  // Portálon a body-ba: a fejléc elmosott/áttetsző szülői ne vágják le a fix réteget.
  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={partner ? `${partner.nev} – partner adatai` : "Partner adatai"}>
      <div className="absolute inset-0 bg-[rgba(20,40,70,.2)] backdrop-blur-[6px]" onClick={onBezar} />
      <div className={`absolute bottom-5 left-[100px] right-5 top-9 grid grid-cols-[250px_330px_minmax(0,1fr)] gap-3 rounded-[18px] bg-white/30 p-3 text-[#14202c] ${UVEG}`}>
        {/* Bal: kereső találatai */}
        <div className={`flex min-h-0 flex-col overflow-y-auto rounded-[18px] bg-white/50 p-2.5 ${UVEG}`}>
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3 top-[7px] text-base leading-none text-[#5d6876]">⌕</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              placeholder="Másik cég…"
              aria-label="Cég keresése"
              className="h-9 w-full rounded-full border border-white/65 bg-white/60 pl-8 pr-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
          {cegek.length ? (
            <>
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3`}>Cég</div>
              {cegek.map((c) => (
                <button
                  key={c.partnerId}
                  type="button"
                  onClick={() => { setSzuro(null); onValt(c.partnerId!); }}
                  className={c.partnerId === partnerId
                    ? "mb-0.5 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] font-extrabold text-white shadow-[var(--glow-primary)] [background-image:var(--grad-primary)]"
                    : "mb-0.5 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] hover:bg-white/70"}
                >
                  {c.cimke}
                </button>
              ))}
            </>
          ) : null}
          {viszonylatok.length ? (
            <>
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3 flex`}>Viszonylat{szuro ? <button type="button" onClick={() => setSzuro(null)} className="ml-auto font-bold normal-case tracking-normal text-primary">mind</button> : null}</div>
              {viszonylatok.map(([v, n]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSzuro(szuro === v ? null : v)}
                  aria-pressed={szuro === v}
                  className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-left text-[12.5px] ${szuro === v ? "bg-white font-bold" : "hover:bg-white/70"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{v}</span>
                  <DbJel n={n} />
                </button>
              ))}
            </>
          ) : null}
          {talalat.fuvarok.length ? (
            <>
              <div className={`${CIMKE} mx-1.5 mb-1 mt-3`}>Megbízás</div>
              {talalat.fuvarok.map((f) => (
                <Link key={f.id} href={`/fuvarozas2/megbizasok?reszlet=${f.id}`} onClick={onBezar} className="rounded-[10px] px-2.5 py-1 text-[12px] hover:bg-white/70">
                  <b>#{f.id}</b> · {f.ut}
                </Link>
              ))}
            </>
          ) : null}
        </div>

        {/* Közép: a cég */}
        <div className={`min-h-0 overflow-y-auto rounded-[18px] bg-white/60 p-3 ${UVEG}`}>
          <div className="-m-3 mb-2.5 rounded-t-[18px] border-b-[3px] border-[#0A84FF] bg-gradient-to-br from-[#1c2c3c] to-[#0d1b24] p-3 text-white">
            <div className="text-[19px] font-extrabold leading-tight">{partner?.nev ?? (toltes ? "Betöltés…" : "—")}</div>
            {partner?.szekhely ? <div className="text-xs opacity-75">{partner.szekhely}</div> : null}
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
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <Kpi cim="Munkák" ertek={szam(partner.megbizas_db)} al={`utolsó ${nap(partner.utolso_megbizas)}`} szin="#0A84FF" />
                <Kpi cim="Forgalom" ertek={forgalom ? rovidPenz(forgalom.osszeg, forgalom.penznem) : "—"} al={forgalom && dijas.length && forgalom.penznem === fo ? `átl. ${rovidPenz(forgalom.osszeg / dijas.length, fo)} / munka` : undefined} szin="#1f9d45" />
                <Kpi cim="Átlag km-díj" ertek={km ? kmDij(km.perKm, km.penznem) : "—"} al={km ? `${km.munka} munkából` : undefined} szin="#AF52DE" />
                <Kpi cim="Fizetési nap" ertek={partner.fizetesNap ? szam(partner.fizetesNap.atlag) : "—"} al={`tényleges${partner.fizetesi_hatarido_nap ? ` · szerződés ${partner.fizetesi_hatarido_nap}` : ""}`} szin="#d99a14" />
                <Kpi cim="Nyitott számla" ertek={nyitott ? szam(nyitott.db) : "0"} al={nyitott ? `${penz(nyitott.osszeg, nyitott.penznem)}${nyitott.lejart ? ` · ${nyitott.lejart} lejárt` : ""}` : undefined} szin={nyitott?.lejart ? "#d83a3a" : "#14202c"} />
                <Kpi cim="Rakodási idő" ertek={partner.rakodasFelrako || partner.rakodasLerako ? `${partner.rakodasFelrako?.perc ?? "—"} / ${partner.rakodasLerako?.perc ?? "—"} p` : "—"} al="felrakó / lerakó" szin="#0e6b74" />
              </div>
              {partner.megjegyzes ? <p className="mt-2 rounded-[12px] bg-white/50 px-2.5 py-1.5 text-xs">{partner.megjegyzes}</p> : null}
              <Link href="/fuvarozas2/partnerek" onClick={onBezar} className="mt-2 inline-block text-xs font-semibold text-primary">Partnerek oldal →</Link>
            </>
          ) : null}
        </div>

        {/* Jobb: eddigi megbízások */}
        <div className={`flex min-h-0 flex-col rounded-[18px] bg-white/50 p-3 ${UVEG}`}>
          <div className="mb-1.5 flex items-center gap-2">
            <b className="text-sm">Eddigi megbízások</b>
            <span className="text-xs text-[#5d6876]">
              {toltes ? "betöltés…" : `${megbizasok.length} db · ${csoportok.length} különböző viszonylat/díj · azonosak összevonva`}
              {szuro ? ` · szűrve: ${szuro}` : ""}
            </span>
            <button type="button" onClick={onBezar} aria-label="Bezárás" className="ml-auto grid size-8 place-items-center rounded-full text-lg text-[#5d6876] hover:bg-white/70">✕</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full border-separate border-spacing-y-[3px] text-[12.5px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-[.04em] text-[#5d6876]">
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
                {lathato.map((c: ViszonylatCsoport) => (
                  <tr key={c.kulcs} className="bg-white/55">
                    <td className="rounded-l-lg px-2 py-1.5 font-bold" title={c.cim}>{c.felrako} → {c.lerako}</td>
                    <td><DbJel n={c.megbizasok.length} /></td>
                    <td className="whitespace-nowrap pr-2 text-right font-extrabold tabular-nums">{c.fuvardij != null ? penz(c.fuvardij, c.penznem) : "—"}</td>
                    <td className="pr-2 text-right tabular-nums">{c.km ?? "—"}</td>
                    <td className="pr-2 text-right tabular-nums text-[#5d6876]" title={c.perKm != null ? kmDij(c.perKm, c.penznem) : undefined}>{c.perKm != null ? (c.penznem === "Ft" ? szam(c.perKm) : c.perKm.toLocaleString("hu-HU", { minimumFractionDigits: 2 })) : "—"}</td>
                    <td className="whitespace-nowrap pr-2 text-[#5d6876]">{nap(c.utolso)}</td>
                    <td className="rounded-r-lg py-1">
                      {c.megbizasok.map((m) => (
                        <Link
                          key={m.id}
                          href={`/fuvarozas2/megbizasok?reszlet=${m.id}`}
                          onClick={onBezar}
                          title={`${m.datum ?? ""}${m.szamla_szam ? ` · ${m.szamla_szam}` : ""}${m.fizetve ? " · fizetve" : m.szamla_szam ? " · nyitott" : ""}`}
                          className="mr-0.5 inline-block rounded-full bg-[rgba(10,132,255,.14)] px-[7px] py-px text-[11px] font-bold text-[#0060DF] hover:bg-[rgba(10,132,255,.25)]"
                        >
                          #{m.id}
                        </Link>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!toltes && !megbizasok.length && !hiba ? <p className="px-2 text-sm text-[#5d6876]">Ennek a partnernek még nincs megbízása.</p> : null}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

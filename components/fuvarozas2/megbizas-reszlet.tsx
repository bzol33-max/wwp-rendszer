"use client";

import { ablakFelirat } from "@/lib/fuvarozas2/ablak-alap";
import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { valtAllapot, setSzamlaSzam, setMegjegyzes, torolMegbizast, visszaallitTorolt, forgatFuvarlevelOldalt, ujraszkenneldFuvarlevelOldalt } from "@/lib/fuvarozas2/megbizasok";
import type { MegbizasSor, Megallo, Esemeny, Dokumentum } from "@/lib/fuvarozas2/megbizasok";
import type { Allapot } from "@/lib/fuvarozas/allapot";
import type { PartnerAdatJavaslat } from "@/lib/fuvarozas2/partnerek";
import { AdatJavaslatSor, PostacimBevitel } from "@/components/fuvarozas2/partner-adat-javaslat";
import { ALLAPOT_CIMKE, LepesBadge, JellegBadge, formatFt, formatIdo, formatNap } from "@/components/fuvarozas2/kozos";
import { SAJAT_FUVAR_KM_DIJ_FT } from "@/lib/fuvarozas2/kalkulator-alap";
import { irodaiMegalloKesz, visszavonMegalloKesz } from "@/lib/fuvarozas/sofor";
import { SzamlazasiSegedGomb } from "@/components/fuvarozas2/szamlazasi-seged";
import { PapirGomb } from "@/components/fuvarozas2/papir-gomb";
import { PAPIR_HIANY_SZOVEG, PAPIR_NINCS_NYUGTAZVA } from "@/lib/megbizasok/papir-alap";
import { megbizasCim, utolsoVaros, varos } from "@/lib/megbizasok/megjelenites";
import { PecsetLejelento } from "@/components/fuvarozas2/pecset-lejelento";
import { cn } from "@/lib/utils";

const GOMB_CIMKE: Partial<Record<Allapot, string>> = {
  tervezett: "Jóváhagyás → Tervezett",
  folyamatban: "Megérkezett → Folyamatban",
  teljesitve: "Teljesítve",
  szamlazva: "Számlázva",
  postazva: "Postázva ✓ (kész)",
  lezart: "Lezárás",
};
// Visszalépő élek — kevésbé hangsúlyos gomb.
const VISSZA: Partial<Record<string, string>> = {
  "folyamatban>tervezett": "Visszaállítás tervezettre",
  "szamlazhato>teljesitve": "Fotó visszavonása",
  "szamlazva>teljesitve": "Számla visszavonása",
  "lezart>postazva": "Visszaállítás (lezárt → postázva)",
  "postazva>szamlazva": "Postázás visszavonása (nem ment el)",
};

export function MegbizasReszlet({
  sor, megallok, esemenyek, dokumentumok, celok, partnerJavaslatok = [], szerkeszthet, elszamolasJog, fuvarozasJog, egyOszlop = false,
  ablak = false, kocsi, bezarHref, fejlecGombok,
}: {
  /** Széles ablak a listák fölött: kocsi-színű fejléc, életút-sáv, „Most:” doboz, két hasáb (2026-12-05). */
  ablak?: boolean;
  /** A kocsi színe és a sofőr neve a fejléchez. */
  kocsi?: { c: string; l: string; nev: string };
  /** Az ablak bezárása (✕) — csak ablak módban. */
  bezarHref?: string;
  /** A fejléc jobb oldalára kerülő gombok (Szerkesztés, Újraolvasás…). */
  fejlecGombok?: React.ReactNode;
  sor: MegbizasSor; megallok: Megallo[]; esemenyek: Esemeny[]; dokumentumok: Dokumentum[]; celok: Allapot[];
  partnerJavaslatok?: PartnerAdatJavaslat[];
  szerkeszthet: boolean; elszamolasJog: boolean;
  /** A megjegyzés és a törlés csak a Fuvarozás szerkesztőjéé (setMegjegyzes, torolMegbizast) — az elszámolás-jog ehhez kevés. */
  fuvarozasJog: boolean;
  /** A munkaasztal keskeny jobb oszlopában egy oszlopba rendeződik. */
  egyOszlop?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, confirmDialog] = useConfirm();
  const [szamla, setSzamla] = useState(sor.szamla_szam ?? "");
  const [megj, setMegj] = useState(sor.megjegyzes ?? "");
  const fuvarlevelek = dokumentumok.filter((d) => d.tipus === "fuvarlevel");
  const fuvarlevelDb = fuvarlevelek.length;

  async function valt(hova: Allapot, kezi = false) {
    // Postázás papír-nyugtázás nélkül: figyelmeztet, nem tilt (2026-10-11).
    if (hova === "postazva" && sor.jelleg === "ber" && !sor.papirok_beerkeztek_at
      && !(await confirm(`${PAPIR_NINCS_NYUGTAZVA}. Biztosan postára ment?`, { title: "Postázva?", confirmLabel: "Postázva" }))) return;
    start(async () => {
      const r = await valtAllapot(sor.id, hova, { kezi, kliensUuid: crypto.randomUUID() });
      if (r.ok) { toast.success(`${ALLAPOT_CIMKE[hova]}`); router.refresh(); }
      else toast.error(r.hiba);
    });
  }

  // Téves sofőri (vagy GPS lapos) „Kész” visszavonása a megálló-soron — ha
  // ez zárta le a fuvart, az is visszanyílik (lib/fuvarozas/sofor.ts).
  // A megálló indexe a sorszám szerinti pozíció (003-as trigger leképezése).
  // Irodai lejelentés: melyik megálló űrlapja van nyitva, és milyen időponttal (helyi idő, „YYYY-MM-DDTHH:MM”).
  const [lejelent, setLejelent] = useState<{ index: number; mikor: string } | null>(null);
  const helyiMost = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
  function keszRogzit(m: Megallo, index: number, mikor: string) {
    start(async () => {
      try {
        const r = await irodaiMegalloKesz(sor.id, index, new Date(mikor).toISOString());
        toast.success(r.fuvarLezarva ? "Rögzítve — a fuvar teljesítve." : `${m.tipus === "felrako" ? "Felrakás" : "Lerakás"} rögzítve.`);
        setLejelent(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Nem sikerült rögzíteni.");
      }
    });
  }

  async function keszVisszavon(m: Megallo, index: number) {
    if (!(await confirm(`${m.sorszam}. ${m.tipus === "felrako" ? "felrakó" : "lerakó"}: ${m.cim_nyers}\nkész ${formatIdo(m.sofor_kesz_at)} (${m.sofor_kesz_by ?? "sofőr"})\n\nHa ez zárta le a fuvart, a fuvar visszakerül Folyamatban állapotba.`, { title: "Kész jelölés visszavonása?", confirmLabel: "Visszavonom" }))) return;
    start(async () => {
      try {
        const r = await visszavonMegalloKesz(sor.id, index);
        toast.success(r.fuvarVisszanyitva ? "Visszavonva — a fuvar újra folyamatban." : "Kész jelölés visszavonva.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Nem sikerült visszavonni.");
      }
    });
  }

  const elore = celok.filter((c) => !VISSZA[`${sor.allapot}>${c}`]);
  const vissza = celok.filter((c) => VISSZA[`${sor.allapot}>${c}`]);
  // Kézi kiskapu, amit az ellenőrző csak kontextussal enged:
  const keziLezaras = sor.allapot === "teljesitve" && sor.jelleg === "sajat" && !celok.includes("lezart");

  const fejKartya = (
    <>
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <JellegBadge jelleg={sor.jelleg} />
              <span>{sor.partner_nev ?? "(nincs megbízó)"}</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono text-sm">{sor.hivatkozas ?? (sor.hivatkozas_nincs ? "nincs hivatkozás" : "—")}</span>
              <LepesBadge allapot={sor.allapot} className="ml-auto" />
            </CardTitle>
          </CardHeader>
          <CardContent className={egyOszlop ? "grid gap-y-2 text-sm" : "grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2"}>
            <div><span className="text-muted-foreground">Kocsi:</span> {sor.jarmu_cimke ?? "kocsi nélkül"}{sor.sofor && !(sor.jarmu_cimke ?? "").replace(/\s/g, "").toUpperCase().includes(sor.sofor.split("/")[0].replace(/\s/g, "").toUpperCase()) ? ` · ${sor.sofor}` : ""}</div>
            <div><span className="text-muted-foreground">Díj:</span> {sor.jelleg === "ber" ? formatFt(sor.fuvardij, sor.fuvardij_penznem) : "saját fuvar"}
              {sor.jelleg === "sajat" ? (
                <span className="text-muted-foreground">
                  {" · "}
                  {sor.rakott_km != null
                    ? `bérben kb. ${formatFt(Math.round(sor.rakott_km * SAJAT_FUVAR_KM_DIJ_FT))} (${Math.round(sor.rakott_km)} km × ${SAJAT_FUVAR_KM_DIJ_FT} Ft/km)`
                    : "bérben: a km még számolódik"}
                </span>
              ) : null}</div>
            <div><span className="text-muted-foreground">Áru:</span> {sor.aru ?? "—"}{sor.mennyiseg ? ` · ${sor.mennyiseg}` : ""}</div>
            {sor.kitol ? <div><span className="text-muted-foreground">Kitől:</span> {sor.kitol} → {sor.partner_nev ?? "?"}</div> : null}
            {sor.jelleg === "sajat" ? <div><span className="text-muted-foreground">Szállítólevél:</span> {sor.szallitolevel ?? "még nincs párosítva"}</div> : null}
            <div><span className="text-muted-foreground">Forrás:</span> {sor.forras}{sor.dokumentum_url ? <> · <a className="underline" href={sor.dokumentum_url} target="_blank" rel="noreferrer">megbízás PDF</a></> : null}</div>
            {Array.isArray(sor.hianylista) && sor.hianylista.length > 0 ? (
              <div className="sm:col-span-2 rounded-lg bg-[var(--f2-amb-l)] px-2 py-1 text-[var(--f2-amb)]">Hiánylista: {sor.hianylista.map(String).join(", ")}</div>
            ) : null}
          </CardContent>
        </Card>

    </>
  );
  const megallokKartya = (
    <>
        <Card>
          <CardHeader><CardTitle className="text-base">Megállók</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {megallok.length === 0 ? <p className="text-muted-foreground">Nincs megálló rögzítve — {sor.felrako ?? "—"} → {sor.lerako ?? "—"}</p> : null}
            {megallok.map((m, i) => (
              <div key={m.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-muted/40 px-2.5 py-1.5">
                {/* 2026-12-05: jel + cím + alatta egy apró sor; a cím többé nem zsugorodik szavanként törő hasábbá. */}
                <span className={cn("w-12 shrink-0 rounded-md py-0.5 text-center text-[11px] font-bold tabular-nums", m.tipus === "felrako" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800")} title={m.tipus === "felrako" ? "felrakó" : "lerakó"}>
                  {m.sorszam}. {m.tipus === "felrako" ? "FEL" : "LE"}
                </span>
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block font-medium lg:truncate" title={m.cim_nyers ?? undefined}>{m.cim_nyers}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    terv {formatNap(m.tervezett_nap)}{((f) => (f ? ` ${f}` : ""))(ablakFelirat(m.ablak_tol, m.ablak_ig))}
                    {m.gps_erkezes ? ` · GPS érk ${formatIdo(m.gps_erkezes)}` : ""}{m.gps_tavozas ? ` táv ${formatIdo(m.gps_tavozas)}` : ""}
                    {m.sofor_kesz_at ? ` · kész ${formatIdo(m.sofor_kesz_at)} (${m.sofor_kesz_by ?? "sofőr"})` : ""}
                  </span>
                </span>
                {m.sofor_kesz_at && szerkeszthet && fuvarozasJog ? (
                  <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" disabled={pending} onClick={() => keszVisszavon(m, i)} title="Kész jelölés visszavonása">
                    Visszavonás
                  </Button>
                ) : null}
                {/* Az iroda is lejelentheti (2026-12-05: előre rakodás pénteken a hétfői fuvarra) — nappal és órával. */}
                {!m.sofor_kesz_at && szerkeszthet && fuvarozasJog && !["ellenorzesre_var", "lezart", "torolt"].includes(sor.allapot) ? (
                  lejelent?.index === i ? (
                    <span className="flex w-full flex-wrap items-center justify-end gap-2">
                      <span className="text-xs text-muted-foreground">Mikor?</span>
                      <Input type="datetime-local" className="h-8 w-52 text-xs" value={lejelent.mikor} max={helyiMost()} onChange={(e) => setLejelent({ index: i, mikor: e.target.value })} />
                      <Button size="sm" className="h-8 px-3 text-xs" disabled={pending || !lejelent.mikor} onClick={() => keszRogzit(m, i, lejelent.mikor)}>Rögzítem</Button>
                      <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" disabled={pending} onClick={() => setLejelent(null)}>Mégse</Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={pending} onClick={() => setLejelent({ index: i, mikor: helyiMost() })}>
                      {m.tipus === "felrako" ? "Felrakva…" : "Lerakva…"}
                    </Button>
                  )
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>

    </>
  );
  const naploKartya = (
    <>
        <Card>
          <CardHeader><CardTitle className="text-base">Napló</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {esemenyek.map((e) => (
              <div key={e.id} className="flex flex-wrap gap-x-2 border-b border-foreground/5 py-1 last:border-0">
                <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{formatIdo(e.mikor)}</span>
                <span className="font-medium">{e.esemeny}</span>
                {e.allapot_utan ? <span className="text-muted-foreground">{e.allapot_elott ?? "—"} → {e.allapot_utan}</span> : null}
                <span className="text-xs text-muted-foreground">{e.forras}{e.ki ? ` · ${e.ki}` : ""}{e.reszletek?.forras_trigger ? " · régi jelölőből" : ""}{e.reszletek?.indok ? ` · ${String(e.reszletek.indok)}` : ""}</span>
              </div>
            ))}
          </CardContent>
        </Card>
    </>
  );
  const muveletekKartya = (
    <>
        <Card>
          <CardHeader><CardTitle className="text-base">Műveletek</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            {!szerkeszthet ? <p className="text-sm text-muted-foreground">Csak megtekintés.</p> : null}
            {szerkeszthet && elore.map((c) => (
              <Button key={c} size="sm" disabled={pending} onClick={() => valt(c)}>{GOMB_CIMKE[c] ?? ALLAPOT_CIMKE[c]}</Button>
            ))}
            {szerkeszthet && keziLezaras ? (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => valt("lezart", true)}>Lezárás (szállítólevél nélkül, kézi)</Button>
            ) : null}
            {szerkeszthet && vissza.map((c) => (
              <Button key={c} size="sm" variant="outline" disabled={pending} onClick={() => valt(c)}>{VISSZA[`${sor.allapot}>${c}`]}</Button>
            ))}
            {szerkeszthet && elore.length === 0 && vissza.length === 0 && !keziLezaras ? (
              <p className="text-xs text-muted-foreground">Innen nincs engedett lépés — {sor.allapot === "szamlazhato" || sor.allapot === "teljesitve" ? "a számlaszám (lent) viszi tovább — a Számlázz.hu-ból magától is párosul." : "nézd a naplót."}</p>
            ) : null}
          </CardContent>
        </Card>

    </>
  );
  const elszamolasKartya = (
    <>
        {sor.jelleg === "ber" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Elszámolás</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span>Fuvarlevél-fotó</span>
                <span className={sor.foto_van ? "font-medium text-[var(--f2-mint)]" : "text-muted-foreground"}>{sor.foto_van ? "megvan" : "nincs"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Eredeti papír (CMR)</span>
                <span className="flex items-center gap-2">
                  <span className={sor.papirok_beerkeztek_at ? "font-medium text-[var(--f2-mint)]" : "font-medium text-[var(--f2-amb)]"}>{sor.papirok_beerkeztek_at ? `megjött ${formatIdo(sor.papirok_beerkeztek_at)}` : "még nincs"}</span>
                  {elszamolasJog && (sor.papirok_beerkeztek_at || ["teljesitve", "szamlazhato", "szamlazva", "postazva"].includes(sor.allapot)) ? <PapirGomb megbizasId={sor.id} megvan={!!sor.papirok_beerkeztek_at} /> : null}
                </span>
              </div>
              {!sor.papirok_beerkeztek_at && (sor.szamla_szam || sor.allapot === "teljesitve" || sor.allapot === "szamlazhato") ? (
                <div className="rounded-lg bg-[var(--f2-amb-l)] px-2 py-1 text-[var(--f2-amb)]">
                  {PAPIR_HIANY_SZOVEG}{sor.szamla_szam ? " — a számla már kiment, a papírt kérd be." : " — számlázni így is lehet."}
                </div>
              ) : null}
              {!sor.szamla_szam && (sor.allapot === "teljesitve" || sor.allapot === "szamlazhato") ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Számla kiállítása a Számlázz.hu-ban</span>
                  <SzamlazasiSegedGomb megbizasId={sor.id} elszamolasJog={elszamolasJog} />
                </div>
              ) : null}
              <div className="flex flex-col gap-1">
                <span>Számlaszám</span>
                <div className="flex gap-2">
                  <Input value={szamla} onChange={(e) => setSzamla(e.target.value)} placeholder="WLLWR-2026-…" disabled={!elszamolasJog || pending} />
                  <Button size="sm" variant="secondary" disabled={!elszamolasJog || pending || szamla.trim() === (sor.szamla_szam ?? "")}
                    onClick={() => start(async () => { const r = await setSzamlaSzam(sor.id, szamla); if (r.ok) { toast.success("Számlaszám mentve"); router.refresh(); } else toast.error(r.hiba); })}>
                    Ment
                  </Button>
                </div>
                {sor.kieg_szamla_szamok?.length ? (
                  <span className="text-xs text-muted-foreground">+ kiegészítő: {sor.kieg_szamla_szamok.join(", ")}</span>
                ) : null}
              </div>
              {sor.email_elment_at ? <div className="flex items-center justify-between gap-2"><span>E-mail elment</span><span className="text-muted-foreground">{formatIdo(sor.email_elment_at)}</span></div> : null}
              <div className="flex items-center justify-between gap-2"><span>Postázva</span><span className="text-muted-foreground">{sor.postazva_at ? formatIdo(sor.postazva_at) : "—"}</span></div>
              <div className="flex flex-col gap-1">
                <span>Postázási cím</span>
                {sor.postazasi_cim ? (
                  <span className="text-muted-foreground">{sor.postazasi_cim}</span>
                ) : partnerJavaslatok.some((j) => j.mezo === "postazasi_cim") ? (
                  partnerJavaslatok.filter((j) => j.mezo === "postazasi_cim").map((j) => <AdatJavaslatSor key={j.id} j={j} szerkeszthet={fuvarozasJog} mezoNelkul />)
                ) : sor.partner_id && fuvarozasJog ? (
                  <PostacimBevitel partnerId={sor.partner_id} />
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>
              {partnerJavaslatok.some((j) => j.mezo !== "postazasi_cim") ? (
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">A partner további hiányzó adatai — javaslat:</span>
                  {partnerJavaslatok.filter((j) => j.mezo !== "postazasi_cim").map((j) => <AdatJavaslatSor key={j.id} j={j} szerkeszthet={fuvarozasJog} />)}
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2"><span>Fizetési határidő</span><span className="text-muted-foreground">{sor.fizetesi_hatarido_nap != null ? `${sor.fizetesi_hatarido_nap} nap` : "—"}</span></div>
              {sor.partner_id ? <a href={`/fuvarozas2/partnerek?nyit=${sor.partner_id}#p-${sor.partner_id}`} className="text-xs font-semibold text-primary hover:underline">A partner adatainak szerkesztése →</a> : null}
            </CardContent>
          </Card>
        ) : null}

    </>
  );
  const dokumentumKartya = (
    <>
        <Card>
          <CardHeader><CardTitle className="text-base">Dokumentumok</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {dokumentumok.length === 0 ? <p className="text-muted-foreground">Nincs.</p> : null}
            {fuvarlevelDb > 0 ? (
              <a
                href={`/api/fuvarozas/fuvarlevel-pdf/${sor.id}`}
                target="_blank"
                rel="noreferrer"
                className="mb-1 w-fit rounded-lg border border-primary px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10"
              >
                Fuvarlevél PDF ({fuvarlevelDb} oldal)
              </a>
            ) : null}
            {dokumentumok.map((d) => {
              // Többoldalas fuvarlevél: az oldalak sorszámot kapnak (1/10, 2/10…).
              const oldal = d.tipus === "fuvarlevel" ? fuvarlevelek.indexOf(d) + 1 : 0;
              const felirat = oldal > 0 ? `Fuvarlevél ${oldal}/${fuvarlevelDb}` : d.fajlnev ?? d.dokumentum_url ?? "—";
              return (
                <div key={d.id} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-xs uppercase text-muted-foreground">{d.tipus ?? "egyéb"}</span>
                  {d.dokumentum_url ? <a className="truncate underline" href={oldal > 0 ? `${d.dokumentum_url}?f=${d.forgatas}&m=${d.meret_byte ?? 0}` : d.dokumentum_url} target="_blank" rel="noreferrer">{felirat}</a> : <span className="truncate">{felirat}</span>}
                  {oldal > 0 && d.van_eredeti ? <a className="shrink-0 text-xs underline" href={`${d.dokumentum_url}?eredeti=1`} target="_blank" rel="noreferrer">eredeti</a> : null}
                  {oldal > 0 && d.van_eredeti && (szerkeszthet || fuvarozasJog) ? (
                    <button
                      type="button"
                      title="Az eredeti fotóból újra elkészíti a lapot"
                      className="shrink-0 rounded border px-1.5 py-0.5 text-xs"
                      onClick={() => start(async () => {
                        const e = await ujraszkenneldFuvarlevelOldalt(d.id);
                        if (!e.ok) { toast.error(e.hiba); return; }
                        toast.success(`${felirat} újra feldolgozva`);
                        router.refresh();
                      })}
                    >
                      újra feldolgoz
                    </button>
                  ) : null}
                  {oldal > 0 && (szerkeszthet || fuvarozasJog) ? <>
                    <button type="button" aria-label={`${felirat} forgatása balra`} className="rounded border px-1.5 py-0.5" onClick={() => start(async () => { try { await forgatFuvarlevelOldalt(d.id, -90); router.refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "A forgatás nem sikerült."); } })}>↺</button>
                    <button type="button" aria-label={`${felirat} forgatása jobbra`} className="rounded border px-1.5 py-0.5" onClick={() => start(async () => { try { await forgatFuvarlevelOldalt(d.id, 90); router.refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "A forgatás nem sikerült."); } })}>↻</button>
                  </> : null}
                </div>
              );
            })}
          </CardContent>
        </Card>

    </>
  );
  const megjegyzesKartya = (
    <>
        <Card>
          <CardHeader><CardTitle className="text-base">Megjegyzés</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            <textarea value={megj} onChange={(e) => setMegj(e.target.value)} disabled={!fuvarozasJog || pending} rows={3}
              aria-label="Megjegyzés" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            <Button size="sm" variant="secondary" disabled={!fuvarozasJog || pending || megj === (sor.megjegyzes ?? "")}
              onClick={() => start(async () => {
                try { await setMegjegyzes(sor.id, megj); toast.success("Mentve"); router.refresh(); }
                catch { toast.error("A megjegyzés nem mentődött el."); }
              })}>Ment</Button>
          </CardContent>
        </Card>

    </>
  );
  const torlesResz = (
    <>
        {fuvarozasJog && !sor.torolt ? (
          sor.szamla_szam || sor.kieg_szamla_szamok?.length ? (
            <p className="text-xs text-muted-foreground">Számlázott fuvar nem törölhető.</p>
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={async () => {
                if (!(await confirm(`Biztosan törlöd? (#${sor.id} · ${sor.partner_nev ?? "megbízó nélkül"} · ${formatNap(sor.felrakas_nap)})`))) return;
                start(async () => {
                  const r = await torolMegbizast(sor.id).catch(() => ({ ok: false as const, hiba: "A törlés nem sikerült." }));
                  if (!r.ok) { toast.error(r.hiba); return; }
                  toast.success("Fuvar törölve");
                  router.push("/fuvarozas2/megbizasok");
                  router.refresh();
                });
              }}
              className="self-start text-sm font-semibold text-[var(--f2-red)] hover:underline disabled:opacity-45"
            >
              Fuvar törlése
            </button>
          )
        ) : null}
        {fuvarozasJog && sor.torolt ? (
          <div className="flex items-center gap-3 rounded-xl bg-[var(--f2-red-l)] px-3 py-2 text-sm">
            <span className="font-semibold text-[var(--f2-red)]">Ez a fuvar törölve van.</span>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={async () => {
                if (!(await confirm(`Visszaállítod a #${sor.id} fuvart? (${sor.partner_nev ?? "megbízó nélkül"} · ${formatNap(sor.felrakas_nap)})`, { title: "Visszaállítás", confirmLabel: "Visszaállítom" }))) return;
                start(async () => {
                  const r = await visszaallitTorolt(sor.id).catch(() => ({ ok: false as const, hiba: "A visszaállítás nem sikerült." }));
                  if (!r.ok) { toast.error(r.hiba); return; }
                  toast.success("Fuvar visszaállítva");
                  router.refresh();
                });
              }}
            >
              Visszaállítás törlésből
            </Button>
          </div>
        ) : null}
    </>
  );

  if (ablak) {
    // ── Széles ablak (2026-12-05, Zoltán: a régi oldalsó ablak „elég gagyi, lapozni kell” → „A” terv) ──
    // Fejléc a kocsi színével, életút-sáv a pecsétekkel, „Most:” doboz a következő lépéssel, két hasáb; a ritkán
    // kellő Napló és Dokumentumok összecsukva. Ugyanazok a kártyák, mint a teljes oldalon — csak más sorrendben.
    const kesz = (m: Megallo) => m.sofor_kesz_at ?? m.gps_tavozas ?? null;
    const felrakok = megallok.filter((m) => m.tipus === "felrako"), lerakok = megallok.filter((m) => m.tipus === "lerako");
    const felKesz = felrakok.length > 0 && felrakok.every(kesz) ? kesz(felrakok[felrakok.length - 1]) : null;
    const leKesz = lerakok.length > 0 && lerakok.every(kesz) ? kesz(lerakok[lerakok.length - 1]) : null;
    const ber = sor.jelleg === "ber";
    const lezart = sor.allapot === "lezart";
    const lepesek: { nev: string; mikor: string | null; kesz: boolean }[] = [
      { nev: "Beérkezett", mikor: sor.letrehozva_at, kesz: true },
      { nev: "Felrakva", mikor: felKesz, kesz: !!felKesz },
      { nev: "Lerakva", mikor: leKesz, kesz: !!leKesz },
      ...(ber ? [
        { nev: "Számla", mikor: null, kesz: !!sor.szamla_szam },
        { nev: "Postázva", mikor: sor.postazva_at, kesz: !!sor.postazva_at },
      ] : []),
      { nev: "Lezárva", mikor: lezart ? sor.allapot_at : null, kesz: lezart },
    ];
    const most = lepesek.findIndex((l) => !l.kesz);
    const elsoNyitott = megallok.findIndex((m) => !kesz(m));
    const lejelenthet = szerkeszthet && fuvarozasJog && !["ellenorzesre_var", "lezart", "torolt"].includes(sor.allapot);
    const foGomb = "h-10 px-4 text-sm font-bold";
    // A következő lépés: cím, magyarázat, és ha van, egy nagy gomb.
    const teendo: { cim: string; al?: string; gomb?: React.ReactNode } =
      sor.torolt ? { cim: "Ez a fuvar törölve van" }
      : sor.allapot === "ellenorzesre_var" ? { cim: "Most: jóvá kell hagyni", al: "Az import beolvasta — nézd át a megállókat és a díjat.", gomb: szerkeszthet && celok.includes("tervezett") ? <Button className={foGomb} disabled={pending} onClick={() => valt("tervezett")}>Jóváhagyás</Button> : undefined }
      : elsoNyitott !== -1 ? {
          cim: megallok[elsoNyitott].tipus === "felrako" ? "Most: felrakásra vár" : "Most: lerakásra vár",
          al: `${megallok[elsoNyitott].cim_nyers} · terv ${formatNap(megallok[elsoNyitott].tervezett_nap)}`,
          gomb: lejelenthet ? <Button className={foGomb} disabled={pending} onClick={() => setLejelent({ index: elsoNyitott, mikor: helyiMost() })}>{megallok[elsoNyitott].tipus === "felrako" ? "Felrakva…" : "Lerakva…"}</Button> : undefined,
        }
      : ber && !sor.szamla_szam ? { cim: "Most: számlázni kell", al: sor.papirok_beerkeztek_at ? "A papír megjött." : `${PAPIR_HIANY_SZOVEG} — számlázni így is lehet.`, gomb: <SzamlazasiSegedGomb megbizasId={sor.id} elszamolasJog={elszamolasJog} /> }
      : ber && !sor.postazva_at ? { cim: "Most: postázni kell", al: `Számla: ${sor.szamla_szam}${sor.postazasi_cim ? ` · ${sor.postazasi_cim}` : " · postázási cím hiányzik"}`, gomb: szerkeszthet && celok.includes("postazva") ? <Button className={foGomb} disabled={pending} onClick={() => valt("postazva")}>Postázva ✓</Button> : undefined }
      : lezart ? { cim: "Kész — lezárva" }
      : elore.length > 0 ? { cim: `Most: ${ALLAPOT_CIMKE[sor.allapot]}`, gomb: szerkeszthet ? <Button className={foGomb} disabled={pending} onClick={() => valt(elore[0])}>{GOMB_CIMKE[elore[0]] ?? ALLAPOT_CIMKE[elore[0]]}</Button> : undefined }
      : { cim: ALLAPOT_CIMKE[sor.allapot], al: ber && sor.postazva_at ? "Postázva — a fizetésre várunk." : undefined };
    const rov = (iso: string | null) => (iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}` : "✓");
    const vanTovabbiLepes = szerkeszthet && (elore.length > 0 || vissza.length > 0 || keziLezaras);
    const kc = kocsi?.c ?? (ber ? "#3a4656" : "#1d7a2a"), kl = kocsi?.l ?? (ber ? "#aab4c2" : "#8fd49a");
    const tomor = "[&_[data-slot=card]]:gap-2 [&_[data-slot=card]]:rounded-xl [&_[data-slot=card]]:py-3 [&_[data-slot=card-header]]:px-3.5 [&_[data-slot=card-content]]:px-3.5 [&_[data-slot=card-title]]:text-[13px] [&_[data-slot=card-title]]:font-semibold [&_[data-slot=card-title]]:uppercase [&_[data-slot=card-title]]:tracking-wide [&_[data-slot=card-title]]:text-muted-foreground";
    return (
      <div className="flex min-h-0 flex-1 flex-col" style={{ "--kc": kc, "--kl": kl } as React.CSSProperties}>
        <header className="flex shrink-0 border-b-4 border-[var(--kl)] text-white">
          <div className="flex min-w-40 flex-col justify-center bg-[linear-gradient(180deg,var(--kc),color-mix(in_srgb,var(--kc)_62%,black))] px-4 py-2.5">
            <b className="truncate text-lg font-extrabold leading-tight [text-shadow:0_1px_3px_rgba(0,0,0,.55)]">{kocsi?.nev ?? sor.jarmu_cimke ?? "kocsi nélkül"}</b>
            <span className="truncate text-xs font-semibold opacity-90">{kocsi ? `${sor.jarmu_kod} · ` : ""}{ber ? "bérfuvar" : "saját fuvar"}</span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center bg-[linear-gradient(160deg,#1c2c3c,#0d1b24)] px-4 py-2.5">
            <b className="truncate text-[17px] leading-tight">#{sor.id} · {megbizasCim(sor)}</b>
            <span className="truncate text-[13px] text-[#cfe8ea]">
              {varos(sor.felrako)} → {utolsoVaros(sor.lerako)}
              {ber ? ` · ${formatFt(sor.fuvardij, sor.fuvardij_penznem)}` : sor.rakott_km != null ? ` · bérben kb. ${formatFt(Math.round(sor.rakott_km * SAJAT_FUVAR_KM_DIJ_FT))}` : ""}
              {sor.hivatkozas ? ` · hiv. ${sor.hivatkozas}` : ""}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 bg-[#0d1b24] px-3">
            {fejlecGombok}
            {bezarHref ? <Link href={bezarHref} scroll={false} aria-label="Bezárás" title="Bezárás (Esc)" className="inline-flex size-9 items-center justify-center rounded-lg border border-white/25 bg-white/10 text-base font-bold hover:bg-white/20">✕</Link> : null}
          </div>
        </header>

        <div className="flex shrink-0 items-start bg-card px-4 py-2.5" aria-label="A fuvar életútja">
          {lepesek.map((l, i) => (
            <Fragment key={l.nev}>
              {i > 0 ? <span className={cn("mt-[14px] h-[3px] flex-1", lepesek[i - 1].kesz && l.kesz ? "bg-[#1a8f5a]" : "bg-[#d6dce6]")} aria-hidden /> : null}
              <span className={cn("flex min-w-16 flex-col items-center gap-0.5 text-[11px]", l.kesz ? "text-foreground" : i === most ? "font-bold text-[#0A84FF]" : "text-muted-foreground")}>
                {i === most && lejelenthet && (l.nev === "Felrakva" || l.nev === "Lerakva")
                  ? <PecsetLejelento fuvarId={sor.id} tipus={l.nev === "Felrakva" ? "felrako" : "lerako"} hely={l.nev === "Felrakva" ? varos(sor.felrako) : null} />
                  : <span className={cn("inline-flex size-[30px] items-center justify-center rounded-full text-[9px] font-bold tabular-nums", l.kesz ? "bg-[#1a8f5a] text-white" : i === most ? "bg-white text-sm text-[#0A84FF] ring-[3px] ring-[#0A84FF]" : "bg-white text-[#b8c0cc] ring-1 ring-inset ring-[#d6dce6]")}>{l.kesz ? rov(l.mikor) : i === most ? "•" : "—"}</span>}
                {l.nev}
              </span>
            </Fragment>
          ))}
        </div>

        <div className={cn("grid min-h-0 flex-1 content-start gap-3 overflow-y-auto border-t border-foreground/10 p-3 lg:grid-cols-[1.15fr_1fr]", tomor)}>
          <div className="flex min-w-0 flex-col gap-3">
            <div className={cn("flex items-center justify-between gap-3 rounded-xl border-2 px-3.5 py-2.5", teendo.gomb ? "border-[#0A84FF] bg-[#eaf3ff]" : "border-foreground/10 bg-card")}>
              <div className="min-w-0">
                <b className="block text-[15px]">{teendo.cim}</b>
                {teendo.al ? <span className="block truncate text-xs text-muted-foreground" title={teendo.al}>{teendo.al}</span> : null}
              </div>
              <div className="shrink-0">{teendo.gomb}</div>
            </div>
            {megallokKartya}
            <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-xl bg-card px-3.5 py-2.5 text-[13px] shadow-[var(--shadow-card)]">
              <span><span className="text-muted-foreground">Áru</span> <b className="font-semibold">{sor.aru ?? "—"}{sor.mennyiseg ? ` · ${sor.mennyiseg}` : ""}</b></span>
              {sor.kitol ? <span><span className="text-muted-foreground">Kitől</span> <b className="font-semibold">{sor.kitol} → {sor.partner_nev ?? "?"}</b></span> : null}
              {!ber ? <span><span className="text-muted-foreground">Szállítólevél</span> <b className="font-semibold">{sor.szallitolevel ?? "még nincs párosítva"}</b></span> : null}
              <span><span className="text-muted-foreground">Forrás</span> <b className="font-semibold">{sor.forras}</b>{sor.dokumentum_url ? <> · <a className="underline" href={sor.dokumentum_url} target="_blank" rel="noreferrer">megbízás PDF</a></> : null}</span>
              <span><span className="text-muted-foreground">Kocsi</span> <b className="font-semibold">{sor.jarmu_cimke ?? "kocsi nélkül"}</b></span>
              {Array.isArray(sor.hianylista) && sor.hianylista.length > 0 ? <span className="w-full rounded-lg bg-[var(--f2-amb-l)] px-2 py-1 text-[var(--f2-amb)]">Hiánylista: {sor.hianylista.map(String).join(", ")}</span> : null}
            </div>
            {megjegyzesKartya}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            {elszamolasKartya}
            {vanTovabbiLepes ? muveletekKartya : null}
            <details className="rounded-xl bg-card shadow-[var(--shadow-card)]" open={dokumentumok.length > 0 && dokumentumok.length <= 3}>
              <summary className="cursor-pointer px-3.5 py-2 text-[13px] font-semibold text-muted-foreground">Dokumentumok · {dokumentumok.length}</summary>
              <div className="[&_[data-slot=card]]:shadow-none [&_[data-slot=card-header]]:hidden">{dokumentumKartya}</div>
            </details>
            <details className="rounded-xl bg-card shadow-[var(--shadow-card)]">
              <summary className="cursor-pointer px-3.5 py-2 text-[13px] font-semibold text-muted-foreground">Napló · {esemenyek.length} bejegyzés</summary>
              <div className="[&_[data-slot=card]]:shadow-none [&_[data-slot=card-header]]:hidden">{naploKartya}</div>
            </details>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-foreground/10 bg-card px-4 py-2 text-xs text-muted-foreground">
          <span>Létrehozva {formatIdo(sor.letrehozva_at)} · <LepesBadge allapot={sor.allapot} /></span>
          <div className="flex items-center gap-3">{torlesResz}</div>
        </footer>
        {confirmDialog}
      </div>
    );
  }

  return (
    <div className={egyOszlop ? "flex flex-col gap-4" : "grid gap-4 lg:grid-cols-[2fr_1fr]"}>
      <div className="flex flex-col gap-4">
        {fejKartya}
        {megallokKartya}
        {naploKartya}
      </div>

      <div className="flex flex-col gap-4">
        {muveletekKartya}
        {elszamolasKartya}
        {dokumentumKartya}
        {megjegyzesKartya}
        {torlesResz}
      </div>
      {confirmDialog}
    </div>
  );
}

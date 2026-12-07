import Link from "next/link";
import { requireSession } from "@/lib/auth/dal";
import { megbizasJogok } from "@/lib/megbizasok/jogok";
import { getBerFuvarAdat, getKetOszlop, getMegbizas } from "@/lib/fuvarozas2/megbizasok";
import { getParositatlanFuvarszamlak } from "@/lib/fuvarozas/megbizasok";
import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { MegbizasReszlet } from "@/components/fuvarozas2/megbizas-reszlet";
import { OszlopLista, munkaasztalLink, type MunkaasztalSzuro } from "@/components/fuvarozas2/munkaasztal";
import { KeresoJavaslatok } from "@/components/fuvarozas2/kereso-javaslatok";
import { ReszletLap } from "@/components/fuvarozas2/reszlet-lap";
import { formatFt } from "@/components/fuvarozas2/kozos";
import { SajatFuvarUrlap, VisszaveszemGomb } from "@/components/fuvarozas2/sajat-fuvar-urlap";
import { getSajatFuvarSegedlet } from "@/lib/fuvarozas2/sajat-fuvar";
import { BerFuvarUrlap, DriveFrissitesGomb, UjraolvasasGomb } from "@/components/fuvarozas2/berfuvar";
import { uresBerFuvar } from "@/lib/fuvarozas2/berfuvar";
import { getJarmuvek } from "@/lib/fuvarozas/jarmuvek-db";
import { jarmuLabel } from "@/lib/fuvarozas/vehicles";
import { MegbizasokAsztal, VisszaElvinniGomb } from "@/components/fuvarozas2/megbizasok-asztal";
import { getElvinniHet } from "@/lib/megbizasok/elvinni-het";
import { elvinniOszlop } from "@/lib/megbizasok/elvinni-szabalyok";
import { getPenzLista } from "@/lib/fuvarozas2/penz-lista";
import { PENZ_SZUROK, type PenzSzuro } from "@/lib/fuvarozas2/penz-lista-alap";
import { PenzCsempek, PenzSzuroSav, PenzTabla } from "@/components/fuvarozas2/penz-nezet";
import { KocsiSinek } from "@/components/fuvarozas2/kocsi-sinek";
import { getKocsiSinekAdat } from "@/lib/fuvarozas2/kocsi-sinek";
import { OSZLOP_SZIN } from "@/lib/fuvarozas2/kocsi-szinek";
import type { KocsiSzinek } from "@/components/fuvarozas2/megbizasok-asztal";
import { cn } from "@/lib/utils";
import st from "@/components/fuvarozas2/ma-het.module.css";

export const dynamic = "force-dynamic";

// Megbízások (2026-10-07, Budaházi Zoltán): asztali B — szakasz-oszlopok,
// az Elvinni való saját fuvarok heti kocsinaptárával; a kis kijelzőkön a
// korábbi felület marad.
// Megbízások (2026-09-30, Budaházi Zoltán: 1-es terv, B-változat): balra a
// bérfuvarok, jobbra a saját fuvarok, minden nyitott szakasz egyszerre. A
// saját oszlop tetején lenyíló „+ Új saját fuvar”; az előre beírt saját
// fuvar ugyanott nyílik szerkesztésre. Minden más sor részlete jobbról
// becsúszó lapon. A régi linkek szakasz-/jelleg-/kocsi-paramétere
// (Ma oldal, korábbi könyvjelzők) nem szűr többé — minden szakasz látszik.
// 2026-10-12: a Pénz / Munkafolyamat kapcsoló megszűnt — egy asztali nézet.
// 2026-10-21 (1-es terv, a 10 TMS összevetéséből): életút-tábla — a bérfuvar
// a fizetésig a táblán marad (Kiküldve · Lejárt · Fizetve), a saját fuvar
// külön sávban, a kész saját fuvar az utolsó 7 napból is látszik.

export default async function Page({ searchParams }: {
  searchParams: Promise<{ q?: string; reszlet?: string; uj?: string; szerk?: string; ujber?: string; jelleg?: string; elvinni?: string; het?: string; penz?: string; sajat?: string; nezet?: string; kocsi?: string }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.trim() || undefined;
  const reszletId = sp.reszlet && /^\d+$/.test(sp.reszlet) ? sp.reszlet : undefined;
  const uj = sp.uj === "1";
  const szuro: MunkaasztalSzuro = { q, reszlet: reszletId, uj, szerk: sp.szerk === "1", ujBer: sp.ujber === "1", jelleg: sp.jelleg === "ber" || sp.jelleg === "sajat" ? sp.jelleg : undefined, elvinni: sp.elvinni && /^\d+$/.test(sp.elvinni) ? sp.elvinni : undefined, het: sp.het && /^\d{4}-\d{2}-\d{2}$/.test(sp.het) ? sp.het : undefined,
    penz: PENZ_SZUROK.some((f) => f.k === sp.penz) ? sp.penz : undefined, sajatIs: sp.sajat === "1", regi: sp.nezet === "regi" };
  // 2026-10-12 (Budaházi Zoltán): az asztali Megbízások egyetlen nézete a
  // munkafolyamat (szakasz-oszlopok); a pénz-nézet csempéi és szűrői fölötte.
  // Szűrő nélkül minden nyitott látszik; a pénz-adat a csempékhez és a kártyák
  // jeleihez akkor is kell.
  const penz = szuro.penz as PenzSzuro | undefined;

  const session = await requireSession();
  const jogok = megbizasJogok(session);
  const szerkeszthet = jogok.szerkeszti;
  const [asztal, reszlet, parositatlan, penzLista] = await Promise.all([
    getKetOszlop({ q }),
    reszletId ? getMegbizas(reszletId) : Promise.resolve(null),
    getParositatlanFuvarszamlak(60).catch(() => []),
    getPenzLista(penz ?? "mind", !!szuro.sajatIs),
  ]);
  // Az előre beírt saját fuvar a saját oszlop űrlapjában nyílik, nem a lapon.
  const elokeszitett = szerkeszthet && reszlet?.sor.elokeszites ? reszlet.sor : null;
  const urlapNyitva = szerkeszthet && (uj || !!elokeszitett);
  const segedlet = urlapNyitva ? await getSajatFuvarSegedlet() : null;
  const kocsiLista = (await getJarmuvek()).map(jarmuLabel);
  const lapon = reszlet && !elokeszitett ? reszlet : null;
  const visszaveheto =
    szerkeszthet && lapon && lapon.sor.jelleg === "sajat" && !lapon.sor.elokeszites &&
    (lapon.sor.allapot === "tervezett" || lapon.sor.allapot === "folyamatban") &&
    !lapon.megallok.some((m) => m.gps_erkezes || m.sofor_kesz_at);
  const bezar = munkaasztalLink(szuro, { reszlet: undefined, uj: false, szerk: false, ujBer: false });
  // Bérfuvar: szerkesztés a lapon (?szerk=1), kézi új bérfuvar (?ujber=1).
  const berSzerk = szerkeszthet && szuro.szerk && lapon?.sor.jelleg === "ber" ? await getBerFuvarAdat(lapon.sor.id) : null;
  const nyitottak = [...asztal.ber, ...asztal.sajat].filter(s => elvinniOszlop(s));
  // Pénz-szűrőnél a postázott / lezárt találatok (egyik nyitott oszlopban sincsenek) a tábla alul.
  const oszlopban = new Set([...asztal.ber, ...asztal.sajat].filter((s) => s.szakasz !== "archiv").map((s) => s.id));
  const lezartTalalat = penz ? penzLista.sorok.filter((s) => !oszlopban.has(s.id)) : [];
  const nyitottReszlet = szuro.elvinni ? await getMegbizas(szuro.elvinni) : null;
  const [elvinniHet, gyorsHelyek] = await Promise.all([
    szuro.elvinni && nyitottReszlet?.sor.idopont_nyitott
      ? getElvinniHet(szuro.elvinni, sp.het)
      : Promise.resolve(null),
    szerkeszthet ? getSajatFuvarSegedlet() : Promise.resolve(null),
  ]);
  const ujBerLap = szerkeszthet && szuro.ujBer && !lapon;
  // 2026-11-18 (Q5b-F terv): az asztali alapnézet a „Kocsi-sínek”; a régi
  // életút-tábla a ?nezet=regi címen és a pénz-szűrős linkeken marad elérhető.
  const sinNezet = sp.nezet !== "regi" && !penz;
  // A kocsi-adat mindkét nézethez kell: a sínekhez, ill. az életút nézetben a kártyák kocsi-színéhez és pecsétjeihez.
  const kocsiAdat = await getKocsiSinekAdat([...asztal.ber, ...asztal.sajat], asztal.ma, !!q);
  const sinAdat = sinNezet ? kocsiAdat : null;
  const kocsiSzin: KocsiSzinek = Object.fromEntries(kocsiAdat.sinek.map((s, i) => [s.kod, { c: OSZLOP_SZIN[i % OSZLOP_SZIN.length].c, l: OSZLOP_SZIN[i % OSZLOP_SZIN.length].l, nev: s.sofor && s.sofor !== "—" ? s.sofor : s.kod }]));
  const jegyPecsetek = Object.fromEntries([...kocsiAdat.sinek.flatMap((s) => s.jegyek), ...kocsiAdat.talca, ...kocsiAdat.kocsiNelkul].map((j) => [j.sor.id, j.pecsetek]));
  // Nézetkapcsoló (2026-12-05): mindig a kocsis nézet az alap; az életút a ?nezet=regi címen (és a pénz-szűrőknél).
  // 2026-12-07 („3” terv, ikonos frissítéssel): a kapcsoló a kereső elé, egy sorba került — kerek, mint a Kocsik lap gombjai.
  const nezetValto = (
    <div className="flex shrink-0 gap-0.5 rounded-full bg-black/[0.07] p-0.5 text-[13px] font-semibold" role="group" aria-label="Nézet">
      {([[true, "Kocsik szerint", munkaasztalLink({ q }, {})], [false, "Életút szerint", munkaasztalLink({ q, regi: true }, {})]] as const).map(([sin, cimke, href]) => (
        <Link key={cimke} href={href} aria-current={sinNezet === sin ? "true" : undefined}
          className={cn("rounded-full px-3 py-1.5 transition-colors", sinNezet === sin ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          {cimke}
        </Link>
      ))}
    </div>
  );
  // Asztali kereső-sor eleje mindkét nézetben: kapcsoló + kisebb, kerek kereső (+ törlés, ha van keresés).
  const keresoSor = (
    <div className="flex min-w-0 items-center gap-2">
      {nezetValto}
      <div className="w-[420px] min-w-0"><KeresoJavaslatok key={q ?? ""} index={asztal.kereso} kezdo={q ?? ""} tomor /></div>
      {q ? <Link href={sinNezet ? "/fuvarozas2/megbizasok" : "/fuvarozas2/megbizasok?nezet=regi"} className="inline-flex h-9 shrink-0 items-center rounded-full bg-card px-3 text-sm ring-1 ring-foreground/15 hover:bg-muted">× törlés</Link> : null}
    </div>
  );
  const reszletLink = (id: string) => munkaasztalLink(szuro, { reszlet: id, uj: false, szerk: false, ujBer: false });

  const sajatFelso = !szerkeszthet ? null : segedlet ? (
    <SajatFuvarUrlap
      key={elokeszitett?.id ?? "uj"}
      id={elokeszitett?.id ?? null}
      kezdo={{
        datum: elokeszitett?.felrakas_nap ?? "",
        jarmuKod: elokeszitett?.elokeszites_jarmu ?? (sp.kocsi && /^[\w .\/-]{1,40}$/.test(sp.kocsi) ? sp.kocsi : null),
        honnan: elokeszitett?.felrako ?? "",
        hova: elokeszitett?.lerako ?? "",
        kitol: elokeszitett ? elokeszitett.kitol ?? null : "Well-Worn Pallet Kft.",
        kinek: elokeszitett?.partner_nev ?? null,
        megjegyzes: elokeszitett?.megjegyzes ?? null,
      }}
      segedlet={segedlet}
      bezarHref={bezar}
      listaHref={bezar}
      reszletHref={bezar}
      kocsiraHref={bezar}
    />
  ) : (
    <Link
      href={munkaasztalLink(szuro, { uj: true, reszlet: undefined })}
      scroll={false}
      className="flex items-center justify-between gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:opacity-90"
    >
      + Új saját fuvar
      <span className="text-xs font-normal opacity-85">itt nyílik ki</span>
    </Link>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Asztalon (sín-nézet) egysoros fejléc és a Kocsik lap háttere; mobilon és a régi táblás nézetben a megszokott fejléc. */}
      <div className="lg:hidden"><Fuvarozas2Fulek aktiv="/fuvarozas2/megbizasok" cim="Megbízások" /></div>

      <div className={cn("hidden flex-col gap-2 lg:flex", st.lapSima)}>
        <Fuvarozas2Fulek aktiv="/fuvarozas2/megbizasok" cim="Fuvarozás" tomor />
        {sinAdat ? (
          <>
            {parositatlan.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-warning/10 px-4 py-3 text-sm ring-1 ring-warning/25">
                <b className="text-foreground">{parositatlan.length} fuvarszámla nincs fuvarhoz párosítva</b>
                <span className="truncate text-warning">{parositatlan.slice(0, 3).map((p) => `${p.szamlaszam} · ${p.vevo_nev} · ${formatFt(p.netto)}`).join(" | ")}{parositatlan.length > 3 ? " …" : ""}</span>
              </div>
            ) : null}
            <KocsiSinek
              adat={sinAdat}
              szuro={szuro}
              szerkesztheto={szerkeszthet}
              szamlazhat={jogok.elszamol}
              kereso={keresoSor}
              fejlecJobb={szerkeszthet ? <DriveFrissitesGomb ikon /> : null}
            />
          </>
        ) : (
          <>
        <MegbizasokAsztal
          kereso={keresoSor}
          penzSor={<PenzCsempek
            vekony
            adat={penzLista}
            szuro={szuro}
            figyelmeztetes={parositatlan.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-warning/10 px-4 py-3 text-sm ring-1 ring-warning/25">
                <b className="text-foreground">{parositatlan.length} fuvarszámla nincs fuvarhoz párosítva</b>
                <span className="truncate text-warning">{parositatlan.slice(0, 3).map((p) => `${p.szamlaszam} · ${p.vevo_nev} · ${formatFt(p.netto)}`).join(" | ")}{parositatlan.length > 3 ? " …" : ""}</span>
                <span className="text-xs text-muted-foreground">A számlaszámot a fuvar részleteinél lehet beírni.</span>
              </div>
            ) : null}
          />}
          szurok={<PenzSzuroSav adat={penzLista} szuro={szuro} />}
          kocsiSzin={kocsiSzin} jegyek={jegyPecsetek}
          key={szuro.elvinni ?? "lista"} sorok={[...asztal.ber,...asztal.sajat]} nyitottak={nyitottak} szuro={szuro} het={elvinniHet} szerkesztheto={szerkeszthet} helyek={gyorsHelyek?.helyek} jarmuvek={gyorsHelyek?.jarmuvek} ma={asztal.ma} penzIdk={penz ? penzLista.idk : null} penzJelek={penzLista.jelek} szamlazhat={jogok.elszamol} archiv={asztal.archiv} fizetes={penzLista.fizetes} />
          </>
        )}
        {lezartTalalat.length > 0 ? <PenzTabla sorok={lezartTalalat.slice(0, 300)} osszes={lezartTalalat.length} szuro={szuro} elszamolasJog={jogok.elszamol} /> : null}
      </div>
      {szerkeszthet && elokeszitett && segedlet ? <div className="hidden lg:block"><ReszletLap bezarHref={bezar} cim={`#${elokeszitett.id} · Előkészítés`}>{elokeszitett.idopont_nyitott ? null : <VisszaElvinniGomb id={elokeszitett.id} />}{sajatFelso}</ReszletLap></div> : null}

      <div className="lg:hidden">

      {parositatlan.length > 0 ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-[var(--f2-amb-l)] px-4 py-2 text-sm text-[var(--f2-amb)]">
          <span>
            <b className="text-foreground">{parositatlan.length} fuvarszámla nincs fuvarhoz párosítva:</b>{" "}
            {parositatlan.slice(0, 3).map((p) => `${p.szamlaszam} · ${p.vevo_nev} · ${formatFt(p.netto)}`).join(" | ")}
            {parositatlan.length > 3 ? " …" : ""}
          </span>
          <span className="text-xs">A számlaszámot a fuvar részleteinél lehet beírni.</span>
        </div>
      ) : null}

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <KeresoJavaslatok key={q ?? ""} index={asztal.kereso} kezdo={q ?? ""} />
        </div>
        {q ? (
          <Link href="/fuvarozas2/megbizasok" className="mt-1.5 shrink-0 rounded-lg border border-foreground/15 bg-card px-3 py-1.5 text-sm font-semibold hover:bg-muted">
            × keresés törlése
          </Link>
        ) : null}
      </div>
      {q ? (
        <p className="-mt-2 text-sm text-muted-foreground">
          Keresés: „{q}” — {asztal.talalat} találat, az archívval együtt.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <OszlopLista
          cim="Bérfuvarok"
          sorok={asztal.ber}
          ma={asztal.ma}
          szuro={szuro}
          ures={q ? "Nincs találat." : "Nincs nyitott bérfuvar."}
          fejlecJobb={szerkeszthet ? (
            <>
              <DriveFrissitesGomb />
              <Link
                href={munkaasztalLink(szuro, { ujBer: true, reszlet: undefined, uj: false, szerk: false })}
                scroll={false}
                className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground hover:opacity-90"
              >
                + Új bérfuvar
              </Link>
            </>
          ) : null}
        />
        <OszlopLista cim="Saját fuvarok" sorok={asztal.sajat} ma={asztal.ma} szuro={szuro} felso={sajatFelso} ures={q ? "Nincs találat." : "Nincs nyitott saját fuvar."} />
      </div>
      </div>

      {ujBerLap ? (
        <ReszletLap bezarHref={bezar} cim="Új bérfuvar">
          <BerFuvarUrlap kocsiLista={kocsiLista} id={null} kezdo={uresBerFuvar(asztal.ma)} megseHref={bezar} reszletHref={munkaasztalLink(szuro, { reszlet: "{id}", uj: false, szerk: false, ujBer: false }).replace("%7Bid%7D", "{id}")} />
        </ReszletLap>
      ) : null}

      {lapon && berSzerk ? (
        <ReszletLap bezarHref={bezar} cim={`#${lapon.sor.id} · ${lapon.sor.partner_nev ?? "(nincs megbízó)"} — szerkesztés`}>
          <BerFuvarUrlap kocsiLista={kocsiLista} id={lapon.sor.id} kezdo={berSzerk} megseHref={reszletLink(lapon.sor.id)} reszletHref={reszletLink(lapon.sor.id)} />
        </ReszletLap>
      ) : lapon ? (
        <>
        <ReszletLap className="flex lg:hidden" bezarHref={bezar} cim={`#${lapon.sor.id} · ${lapon.sor.partner_nev ?? (lapon.sor.jelleg === "sajat" ? "Saját fuvar" : "(nincs megbízó)")}`}>
          {szerkeszthet && lapon.sor.jelleg === "ber" && !lapon.sor.torolt ? (
            <div className="flex flex-wrap gap-2">
              <Link
                href={munkaasztalLink(szuro, { reszlet: lapon.sor.id, szerk: true })}
                scroll={false}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-90"
              >
                ✎ Szerkesztés (minden mező)
              </Link>
              {lapon.sor.forras === "pdf_import" && lapon.sor.dokumentum_url ? <UjraolvasasGomb id={lapon.sor.id} utanaHref={bezar} /> : null}
            </div>
          ) : null}
          {visszaveheto ? <VisszaveszemGomb id={lapon.sor.id} /> : null}
          <MegbizasReszlet
            {...lapon}
            egyOszlop
            szerkeszthet={jogok.elszamol}
            elszamolasJog={jogok.elszamol}
            fuvarozasJog={jogok.szerkeszti}
          />
        </ReszletLap>
        <ReszletLap szeles className="hidden lg:flex" bezarHref={bezar} cim={`#${lapon.sor.id} · ${lapon.sor.partner_nev ?? (lapon.sor.jelleg === "sajat" ? "Saját fuvar" : "(nincs megbízó)")}`}>
          <MegbizasReszlet
            {...lapon}
            ablak
            bezarHref={bezar}
            kocsi={lapon.sor.jarmu_kod ? kocsiSzin[lapon.sor.jarmu_kod] : undefined}
            fejlecGombok={
              <>
                {szerkeszthet && lapon.sor.jelleg === "ber" && !lapon.sor.torolt ? (
                  <Link href={munkaasztalLink(szuro, { reszlet: lapon.sor.id, szerk: true })} scroll={false} className="rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20">✎ Szerkesztés</Link>
                ) : null}
                {szerkeszthet && lapon.sor.jelleg === "ber" && !lapon.sor.torolt && lapon.sor.forras === "pdf_import" && lapon.sor.dokumentum_url ? <UjraolvasasGomb sotet id={lapon.sor.id} utanaHref={bezar} /> : null}
                {visszaveheto ? <VisszaveszemGomb id={lapon.sor.id} /> : null}
              </>
            }
            szerkeszthet={jogok.elszamol}
            elszamolasJog={jogok.elszamol}
            fuvarozasJog={jogok.szerkeszti}
          />
        </ReszletLap>
        </>
      ) : null}
      {szerkeszthet && uj && segedlet ? <div className="hidden lg:block"><ReszletLap bezarHref={bezar} cim="Új saját fuvar">{sajatFelso}</ReszletLap></div> : null}
    </div>
  );
}

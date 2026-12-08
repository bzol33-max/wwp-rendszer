import Link from "next/link";
import type { ReactNode } from "react";
import { requireSession } from "@/lib/auth/dal";
import { cn } from "@/lib/utils";
import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { TervLapozo } from "./terv-lapozo";
import { KozosKalkulator } from "@/components/fuvarozas2/kozos-kalkulator";
import { TimocomAjanlatKartya, TimocomBefogado, TimocomLista } from "@/components/fuvarozas2/timocom";
import { KeresesiJavaslatok, KivalasztottIrany } from "@/components/fuvarozas2/kereses-javaslat";
import { getKalkulatorJarmuvek } from "@/lib/fuvarozas2/kalkulator";
import { getTimocomAjanlat, getTimocomAjanlatok } from "@/lib/fuvarozas2/timocom";
import { kalkulatorMegallo } from "@/lib/fuvarozas2/timocom-ajanlat";
import { getKeresesJavaslatok } from "@/lib/fuvarozas2/kereses-javaslat";

// Térkép fül (2026-12-08, Zoltán): az Útvonaltervező ne külön oldalként nyíljon,
// hanem a Fuvarozás fülsora alatt, mint a Kocsik és a Megbízások. A térkép maga
// változatlanul a public/utvonaltervezo.html (MapLibre 3D, HU-GO, élő GPS, kocsik
// útja, tachó) — itt egy azonos eredetű keretben fut, így minden funkciója és
// API-hívása (bejelentkezett sütivel) ugyanúgy működik. Beágyazva a saját
// „← Fuvarozás” gombja elrejti magát (a fülsor átveszi a szerepét).
//
// ?terv=1…10 (2026-12-08, IDEIGLENES): a Térkép + Ajánlat egy lapra vonásának tíz
// valódi terve, élő adattal. A választás után a nem választott tervek törlődnek.
export const dynamic = "force-dynamic";

const TERVEK: { n: string; nev: string }[] = [
  { n: "1", nev: "Bal panel + térkép" },
  { n: "2", nev: "Lebegő panel" },
  { n: "3", nev: "Kocsisor felül" },
  { n: "4", nev: "Jobb panel fülekkel" },
  { n: "5", nev: "Térkép felül, 3 oszlop" },
  { n: "6", nev: "Kocsik balra, kalkulátor jobbra" },
  { n: "7", nev: "Térkép + alsó fiók" },
  { n: "8", nev: "Timocom-sáv felül" },
  { n: "9", nev: "Fele-fele" },
  { n: "10", nev: "Kalkulátor-sáv + térkép" },
];

function Terkep({ className }: { className?: string }) {
  return (
    <iframe
      src="/utvonaltervezo.html"
      title="Útvonaltervező térkép"
      className={cn("w-full rounded-xl border-0 shadow-[var(--shadow-card)]", className)}
      allow="fullscreen; clipboard-write"
    />
  );
}

// Keskeny panelben a komponensek képernyőszélesség szerinti rácsai egy oszlopba esnek.
const SZUK = "ajanlat-szuk";
const SZUK_CSS = `.${SZUK} [class*="grid-cols-"]{grid-template-columns:minmax(0,1fr)!important}`;

export default async function Page({ searchParams }: {
  searchParams: Promise<{ terv?: string; p?: string; id?: string; kocsi?: string; irany?: string }>;
}) {
  const session = await requireSession();
  if (!session.can("fuvarozas").view) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-1 text-center">
        <p className="text-sm font-medium">Nincs jogosultságod ehhez az oldalhoz.</p>
      </div>
    );
  }
  const sp = await searchParams;
  const terv = TERVEK.some((t) => t.n === sp.terv) ? sp.terv! : null;

  if (!terv) {
    return (
      <div className="flex flex-col gap-3">
        <Fuvarozas2Fulek aktiv="/fuvarozas2/terkep" cim="Fuvarozás" tomor />
        <Terkep className="h-[calc(100vh-7rem)] min-h-[520px]" />
      </div>
    );
  }

  // Az Ajánlat lap adatai (app/fuvarozas2/timocom/page.tsx) — ugyanazok a lekérdezések.
  const [aktiv, lista, jarmuvek, javaslat] = await Promise.all([
    sp.id ? getTimocomAjanlat(sp.id) : Promise.resolve(null),
    getTimocomAjanlatok(30),
    getKalkulatorJarmuvek(),
    getKeresesJavaslatok(),
  ]);
  const kocsi = sp.kocsi ?? null, irany = sp.irany ?? null;
  const valasztott = javaslat?.kocsik.find((k) => k.kod === kocsi);
  const valIrany = valasztott?.iranyok.find((i) => i.kulcs === irany);
  const honnan = valIrany && valasztott?.szabad ? valasztott.szabad.hely.varos : "";
  const hova = valIrany ? valIrany.cel.varos : "";

  // Használat (2026-12-08): a behozó leírása egyszeri beállítás — csukva indul; a lista csak a legutóbbi 8.
  const befogado = <TimocomBefogado key={aktiv?.id ?? "uj"} vanAktiv />;
  const merre = <KeresesiJavaslatok adat={javaslat} kocsi={kocsi} irany={irany} />;
  const kalkulator = aktiv ? (
    <div className="flex flex-col gap-3">
      <TimocomAjanlatKartya sor={aktiv} />
      <KozosKalkulator key={aktiv.id} jarmuvek={jarmuvek} kezdoMegallok={aktiv.ajanlat.helyek.map(kalkulatorMegallo)} terkepNelkul />
    </div>
  ) : (
    <div className="flex flex-col gap-3">
      <KivalasztottIrany adat={javaslat} kocsi={kocsi} irany={irany} />
      <KozosKalkulator key={`kezi-${honnan}-${hova}`} jarmuvek={jarmuvek} kezdoMegallok={[honnan, hova]} terkepNelkul />
    </div>
  );
  const ajanlatLista = <TimocomLista sorok={lista.slice(0, 8)} aktivId={aktiv?.id ?? null} />;

  const ti = TERVEK.findIndex((t) => t.n === terv);
  const elozo = TERVEK[(ti + TERVEK.length - 1) % TERVEK.length].n, kovetkezo = TERVEK[(ti + 1) % TERVEK.length].n;
  const tervSor = (
    <nav className="flex flex-wrap items-center gap-1 rounded-xl bg-amber-50 px-2 py-1.5 text-xs ring-1 ring-amber-200" aria-label="Tervek">
      <Link href={`/fuvarozas2/terkep?terv=${elozo}`} className="rounded-full px-2.5 py-1 text-base font-bold text-amber-900 hover:bg-amber-100" aria-label="Előző terv">‹</Link>
      {TERVEK.map((t) => (
        <Link key={t.n} href={`/fuvarozas2/terkep?terv=${t.n}`} title={t.nev}
          className={cn("rounded-full px-2.5 py-1 font-semibold", t.n === terv ? "bg-amber-600 text-white" : "text-amber-900 hover:bg-amber-100")}>
          {t.n === terv ? `${t.n} · ${t.nev}` : t.n}
        </Link>
      ))}
      <Link href={`/fuvarozas2/terkep?terv=${kovetkezo}`} className="rounded-full px-2.5 py-1 text-base font-bold text-amber-900 hover:bg-amber-100" aria-label="Következő terv">›</Link>
      <TervLapozo elozo={`/fuvarozas2/terkep?terv=${elozo}`} kovetkezo={`/fuvarozas2/terkep?terv=${kovetkezo}`} />
      <span className="ml-auto text-amber-800">← → billentyűvel is lapozhatsz · a végleges lapon a térkép a kalkulátor útvonalát rajzolja</span>
    </nav>
  );

  const fej = (
    <>
      <style>{SZUK_CSS}</style>
      <Fuvarozas2Fulek aktiv="/fuvarozas2/terkep" cim="Fuvarozás" tomor />
      {tervSor}
    </>
  );

  let tartalom: ReactNode;
  if (terv === "1") {
    tartalom = (
      <div className="grid h-[calc(100vh-10rem)] min-h-[560px] grid-cols-[440px_minmax(0,1fr)] gap-3">
        <aside className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto pr-1")}>
          {befogado}{merre}{kalkulator}{ajanlatLista}
        </aside>
        <Terkep className="h-full" />
      </div>
    );
  } else if (terv === "2") {
    tartalom = (
      <div className="relative h-[calc(100vh-10rem)] min-h-[560px]">
        <Terkep className="h-full" />
        <details open className="absolute bottom-3 left-3 top-[5.5rem] w-[420px] overflow-hidden rounded-2xl bg-white/80 shadow-xl ring-1 ring-black/5 backdrop-blur-xl open:flex open:flex-col">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-sm font-bold">Ajánlat</summary>
          <div className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto px-3 pb-3")}>
            {merre}{kalkulator}{befogado}{ajanlatLista}
          </div>
        </details>
      </div>
    );
  } else if (terv === "3") {
    tartalom = (
      <div className="flex flex-col gap-3">
        {merre}
        <div className="grid h-[calc(100vh-11rem)] min-h-[520px] grid-cols-[520px_minmax(0,1fr)] gap-3">
          <aside className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto pr-1")}>{kalkulator}{befogado}{ajanlatLista}</aside>
          <Terkep className="h-full" />
        </div>
      </div>
    );
  } else if (terv === "4") {
    const p = ["kalk", "merre", "timocom"].includes(sp.p ?? "") ? sp.p! : "kalk";
    const ful = (k: string, nev: string) => (
      <Link key={k} href={`/fuvarozas2/terkep?terv=4&p=${k}`} scroll={false}
        className={cn("flex-1 rounded-lg px-3 py-1.5 text-center text-sm font-semibold", p === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
        {nev}
      </Link>
    );
    tartalom = (
      <div className="grid h-[calc(100vh-10rem)] min-h-[560px] grid-cols-[minmax(0,1fr)_460px] gap-3">
        <Terkep className="h-full" />
        <aside className="flex min-h-0 flex-col gap-3 rounded-2xl bg-card p-3 shadow-[var(--shadow-card)]">
          <div className="flex gap-1 rounded-xl bg-muted/60 p-1">{ful("kalk", "Kalkulátor")}{ful("merre", "Merre keress")}{ful("timocom", "Timocom")}</div>
          <div className={cn(SZUK, "flex min-h-0 flex-col gap-4 overflow-y-auto")}>
            {p === "kalk" ? kalkulator : p === "merre" ? merre : <>{befogado}{ajanlatLista}</>}
          </div>
        </aside>
      </div>
    );
  } else if (terv === "6") {
    tartalom = (
      <div className="grid h-[calc(100vh-10rem)] min-h-[560px] grid-cols-[340px_minmax(0,1fr)_420px] gap-3">
        <aside className={cn(SZUK, "flex flex-col gap-3 overflow-y-auto pr-1")}>{merre}</aside>
        <Terkep className="h-full" />
        <aside className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto pr-1")}>{kalkulator}{befogado}{ajanlatLista}</aside>
      </div>
    );
  } else if (terv === "7") {
    tartalom = (
      <div className="relative h-[calc(100vh-10rem)] min-h-[560px]">
        <Terkep className="h-full" />
        <details open className="absolute inset-x-3 bottom-3 max-h-[46%] overflow-hidden rounded-2xl bg-white/90 shadow-xl ring-1 ring-black/5 backdrop-blur-xl open:flex open:flex-col">
          <summary className="cursor-pointer select-none px-4 py-2 text-sm font-bold">Ajánlat · kalkulátor és árlétra</summary>
          <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 overflow-y-auto px-3 pb-3">
            <div className={cn(SZUK, "flex flex-col gap-3")}>{kalkulator}</div>
            <div className={cn(SZUK, "flex flex-col gap-3")}>{merre}{befogado}{ajanlatLista}</div>
          </div>
        </details>
      </div>
    );
  } else if (terv === "8") {
    tartalom = (
      <div className="flex flex-col gap-3">
        <section className="flex gap-2 overflow-x-auto pb-1" aria-label="Legutóbbi Timocom-ajánlatok">
          {lista.slice(0, 10).map((a) => (
            <Link key={a.id} href={`/fuvarozas2/terkep?terv=8&id=${a.id}`}
              className={cn("min-w-[200px] rounded-xl bg-card px-3 py-2 text-xs shadow-[var(--shadow-card)] ring-1", aktiv?.id === a.id ? "ring-primary" : "ring-foreground/5")}>
              <div className="truncate font-semibold">{a.ajanlat.helyek.length ? `${a.ajanlat.helyek[0].varos} → ${a.ajanlat.helyek[a.ajanlat.helyek.length - 1].varos}` : "Ajánlat"}</div>
              <div className="truncate text-muted-foreground">{a.ajanlat.megbizo ?? ""}</div>
            </Link>
          ))}
          <div className="min-w-[260px]">{befogado}</div>
        </section>
        <div className="grid h-[calc(100vh-15rem)] min-h-[500px] grid-cols-[480px_minmax(0,1fr)] gap-3">
          <aside className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto pr-1")}>{kalkulator}{merre}</aside>
          <Terkep className="h-full" />
        </div>
      </div>
    );
  } else if (terv === "9") {
    tartalom = (
      <div className="grid h-[calc(100vh-10rem)] min-h-[560px] grid-cols-2 gap-3">
        <Terkep className="h-full" />
        <aside className={cn(SZUK, "flex flex-col gap-4 overflow-y-auto pr-1")}>{kalkulator}{merre}{befogado}{ajanlatLista}</aside>
      </div>
    );
  } else if (terv === "10") {
    tartalom = (
      <div className="flex flex-col gap-3">
        <section className="rounded-2xl bg-card p-3 shadow-[var(--shadow-card)]">{kalkulator}</section>
        <Terkep className="h-[62vh] min-h-[440px]" />
        <details className="rounded-2xl bg-card p-3 shadow-[var(--shadow-card)]">
          <summary className="cursor-pointer text-sm font-bold">Merre keress · Timocom-ajánlatok</summary>
          <div className="mt-3 flex flex-col gap-4">{merre}{befogado}{ajanlatLista}</div>
        </details>
      </div>
    );
  } else {
    tartalom = (
      <div className="flex flex-col gap-4">
        <Terkep className="h-[60vh] min-h-[420px]" />
        <div className="grid gap-4 xl:grid-cols-3">
          <section className={cn(SZUK, "flex flex-col gap-3")}>{merre}</section>
          <section className={cn(SZUK, "flex flex-col gap-3")}>{kalkulator}</section>
          <section className={cn(SZUK, "flex flex-col gap-3")}>{befogado}{ajanlatLista}</section>
        </div>
      </div>
    );
  }

  return <div className="flex flex-col gap-3">{fej}{tartalom}</div>;
}

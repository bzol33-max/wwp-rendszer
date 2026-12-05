import Link from "next/link";
import { requireSession } from "@/lib/auth/dal";
import { getMaVaszon } from "@/lib/fuvarozas2/ma-vaszon";
import { getEloreRakodasGyanuk } from "@/lib/fuvarozas2/elore-rakodas";
import { getKocsiSavok, type KocsiSavElotoltes } from "@/lib/fuvarozas2/kocsi-sav";
import { getTervezesHet } from "@/lib/fuvarozas2/tervezes-het";
import { getTervezo, type BejovoSor } from "@/lib/fuvarozas2/tervezo";
import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { MaVaszonNezet } from "@/components/fuvarozas2/ma-vaszon";
import { DontesreVarSor, VisszfuvarRiasztasok } from "@/components/fuvarozas2/kocsi-savok";
import { FejlecJobb, MaHetKocsi } from "@/components/fuvarozas2/ma-het";
import { cn } from "@/lib/utils";
import st from "@/components/fuvarozas2/ma-het.module.css";
import { RamVar } from "@/components/fuvarozas2/ma-het-dont";
import { getKetOszlop } from "@/lib/fuvarozas2/megbizasok";
import { getKocsiSinekAdat, type Jegy } from "@/lib/fuvarozas2/kocsi-sinek";

export const dynamic = "force-dynamic";

// A Fuvarozás kezdőlapja: Ma + hét és a megbízások életútja EGY lapon (2026-12-03,
// C terv — claude/fuvarozas-egy-lap-dontesek-2026-12-03.md). Felül a „Rám vár”
// sáv (az egyetlen teendő-lista, minden tételen „Láttam”), alatta kocsinként egy
// oszlop (4 kocsira méretezve; a még nem dolgozó kocsi keskeny, szaggatott), a
// napokban a megbízás doboza díjjal és a 4 pecséttel. Az ajánlatok az „Ajánlat” allapon vannak.
// 768 px alatt a korábbi mobil Ma nézet marad.
// Fuvarozás-jog nélkül (elszámolás hatókör) csak a mai részek látszanak: a heti
// napok, rések, ajánlatok és döntés-gombok nem.
// Korábbi története: 2026-10-12 „csak a Részletek kell”; 2026-10-17 (B változat,
// docs/fuvarozas-2-kor-terv.md) kocsi-sávok, majd „csak az új maradjon”
// (docs/ma-n1-terv.md); 2026-10-21 metróvonal (V11).
export default async function Page({ searchParams }: { searchParams: Promise<{ het?: string }> }) {
  const sp = await searchParams;
  const session = await requireSession();
  const fuvarozas = session.can("fuvarozas").view;
  const szerk = session.can("fuvarozas").edit;
  const hetParam = sp.het && /^\d{4}-\d{2}-\d{2}$/.test(sp.het) ? sp.het : undefined;

  // A hét (napok, rések, ajánlatok) és a bejövő megbízások csak a Fuvarozás-jogúnak; hiba → a lap a mai részekkel megy tovább.
  const hetP = fuvarozas ? getTervezesHet(undefined, hetParam).catch(() => null) : Promise.resolve(null);
  const tervezoP = fuvarozas ? getTervezo({}).catch(() => null) : Promise.resolve(null);
  // A megbízások jegyei (díj + 4 pecsét) — ugyanaz az adat, mint a Megbízások lapon; hiba → a lap nélkülük megy tovább.
  const jegyP: Promise<Jegy[]> = fuvarozas
    ? getKetOszlop({})
        .then((a) => getKocsiSinekAdat([...a.ber, ...a.sajat], a.ma))
        .then((s) => [...s.talca, ...s.sinek.flatMap((x) => x.jegyek), ...s.kocsiNelkul])
        .catch(() => [])
    : Promise.resolve([]);
  const [adat, het, tervezo, jegyLista] = await Promise.all([getMaVaszon(), hetP, tervezoP, jegyP]);
  const eloreRakodas = fuvarozas ? await getEloreRakodasGyanuk(adat.ma) : [];
  const jegyek = new Map(jegyLista.map((j) => [String(j.sor.id), j]));
  const bejovo: BejovoSor[] = tervezo?.bejovo ?? [];

  // A mobil nézet kocsi-sávjai ugyanezt a hetet és bejövő-számot használják — nem számolunk kétszer.
  const elotoltes: KocsiSavElotoltes = Promise.resolve([het, fuvarozas ? bejovo.length : -1, null] as Awaited<KocsiSavElotoltes>);
  const { savok, dontesreVar, riasztasok } = await getKocsiSavok(adat, elotoltes);
  const savSzerint = new Map(savok.map((s) => [s.kod, s]));

  const hetSorok = new Map((het?.osszegzes?.kocsik ?? []).map((x) => [x.kod, x.het]));

  return (
    <div className="flex flex-col gap-3">
      {/* Telefon (768 px alatt): a korábbi Ma nézet, változatlanul */}
      <div className="flex flex-col gap-3 md:hidden">
        <Fuvarozas2Fulek aktiv="/fuvarozas2" cim="Kocsik" />
        {fuvarozas ? (
          <Link href="/fuvarozas2/tervezes" className="rounded-2xl border border-foreground/10 bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted/50">
            A hét: rések, ajánlatok, bejövő megbízások ›
          </Link>
        ) : null}
        <DontesreVarSor bejovo={dontesreVar.bejovo} kocsiraVar={dontesreVar.kocsiraVar} />
        <VisszfuvarRiasztasok riasztasok={riasztasok} ma={adat.ma} />
        <MaVaszonNezet adat={adat} savok={savok} />
      </div>

      {/* Asztal (768 px-től): egy képernyő — felső sor (menü · Rám vár · gombok), alatta a 4 kocsi egyforma oszlopa (2026-12-03, E terv). */}
      <div className={cn("hidden flex-col gap-2 md:flex", st.lapSima)}>
        <Fuvarozas2Fulek
          aktiv="/fuvarozas2"
          cim="Fuvarozás"
          tomor
          kozep={<RamVar adat={adat} het={het} bejovo={bejovo} jegyek={jegyLista} szerk={szerk} fuvarozas={fuvarozas} eloreRakodas={eloreRakodas} />}
          jobb={<FejlecJobb adat={adat} het={het} szerkeszthet={szerk} />}
        />
        {fuvarozas && !het ? (
          <p className="rounded-xl bg-[var(--f2-amb-l)] px-4 py-1.5 text-sm text-[var(--f2-amb)]">A hét adatai most nem töltődtek be — frissítsd az oldalt; addig csak a mai rész látszik.</p>
        ) : null}
        <div className="grid grid-cols-2 gap-x-0.5 gap-y-2 xl:h-[calc(100dvh-64px)] xl:min-h-[560px] xl:grid-cols-4 xl:gap-y-0.5">
          {adat.kocsik.slice(0, 4).map((k, i) => (
            <MaHetKocsi
              key={k.kod ?? `k-${i}`}
              k={k}
              adat={adat}
              het={het}
              sav={k.kod ? savSzerint.get(k.kod) ?? null : null}
              hetSor={hetSorok.get(k.kod ?? "")}
              szerk={szerk}
              jegyek={jegyek}
              sorszam={i}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

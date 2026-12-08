import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { TerkepAjanlat } from "@/components/fuvarozas2/terkep-ajanlat";
import { TimocomAjanlatKartya, TimocomBefogado, TimocomLista } from "@/components/fuvarozas2/timocom";
import { getKalkulatorJarmuvek } from "@/lib/fuvarozas2/kalkulator";
import { getTimocomAjanlat, getTimocomAjanlatok } from "@/lib/fuvarozas2/timocom";
import { kalkulatorMegallo } from "@/lib/fuvarozas2/timocom-ajanlat";
import { getKeresesJavaslatok } from "@/lib/fuvarozas2/kereses-javaslat";
import { KeresesiJavaslatok, KivalasztottIrany } from "@/components/fuvarozas2/kereses-javaslat";

export const dynamic = "force-dynamic";

// Timocom ajánlat → WWP (fuvarszervező pult, B út). A „→ WWP" könyvjelző-gomb
// ide nyit #d=… adattal; a befogadó elmenti, és ?id=… címre vált.
// 2026-10-12: a fülsorban „Ajánlat” (2026-12-08 óta „Térkép · Ajánlat”, a 3D térképpel egy lapon). Kiválasztott ajánlat nélkül a kézi
// kalkulátor látszik (a régi /fuvarozas2/kalkulator ide irányít át, a
// ?honnan=…&hova=… az első két megálló — pl. a Tervezés „Kalkulátor ezzel a réssel”).
// 2026-10-17 (Q2, docs/ajanlat-q2-terv.md): felül a felszabaduló kocsik 3-3 iránya;
// a „keres” gomb ?kocsi=…&irany=… címre visz, és kitölti a kalkulátort.
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; honnan?: string; hova?: string; kocsi?: string; irany?: string }> }) {
  const sp = await searchParams;
  const [aktiv, lista, jarmuvek, javaslat] = await Promise.all([
    sp.id ? getTimocomAjanlat(sp.id) : Promise.resolve(null),
    getTimocomAjanlatok(30),
    getKalkulatorJarmuvek(),
    getKeresesJavaslatok(),
  ]);
  const kocsi = sp.kocsi ?? null, irany = sp.irany ?? null;
  const valasztott = javaslat?.kocsik.find((k) => k.kod === kocsi);
  const valIrany = valasztott?.iranyok.find((i) => i.kulcs === irany);
  const honnan = valIrany && valasztott?.szabad ? valasztott.szabad.hely.varos : sp.honnan ?? "";
  const hova = valIrany ? valIrany.cel.varos : sp.hova ?? "";

  // 2026-12-08 (Zoltán, „9 · Fele-fele”): a Térkép és az Ajánlat egy lap — balra a 3D térkép,
  // jobbra az Ajánlat. A használati napló alapján a behozó leírása (egyszeri beállítás)
  // csukva indul, és a lista a legutóbbi 8 behozott ajánlat.
  const alatta = (
    <>
      <KeresesiJavaslatok adat={javaslat} kocsi={kocsi} irany={irany} />
      <TimocomBefogado key={aktiv?.id ?? "uj"} vanAktiv />
      <TimocomLista sorok={lista.slice(0, 8)} aktivId={aktiv?.id ?? null} />
    </>
  );
  return (
    <div className="flex flex-col gap-3">
      {/* A keskeny jobb panelben a képernyőszélesség szerinti rácsok egy oszlopba esnek. */}
      <style>{`@media (min-width:1024px){.ajanlat-panel [class*="grid-cols-"]{grid-template-columns:minmax(0,1fr)!important}}`}</style>
      <Fuvarozas2Fulek aktiv="/fuvarozas2/timocom" cim="Fuvarozás" tomor />
      {aktiv ? (
        <TerkepAjanlat
          jarmuvek={jarmuvek}
          kalkulatorKulcs={aktiv.id}
          kezdoMegallok={aktiv.ajanlat.helyek.map(kalkulatorMegallo)}
          felette={<TimocomAjanlatKartya sor={aktiv} />}
          alatta={alatta}
        />
      ) : (
        <TerkepAjanlat
          jarmuvek={jarmuvek}
          kalkulatorKulcs={`kezi-${honnan}-${hova}`}
          kezdoMegallok={[honnan, hova]}
          felette={<>
            {sp.id ? <p className="text-sm text-muted-foreground">Ez az ajánlat nem található.</p> : null}
            <KivalasztottIrany adat={javaslat} kocsi={kocsi} irany={irany} />
          </>}
          alatta={alatta}
        />
      )}
    </div>
  );
}

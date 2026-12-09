import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { TerkepAjanlat } from "@/components/fuvarozas2/terkep-ajanlat";
import { TimocomAjanlatKartya, TimocomBefogado, TimocomLista } from "@/components/fuvarozas2/timocom";
import { getKalkulatorJarmuvek } from "@/lib/fuvarozas2/kalkulator";
import { getTimocomAjanlat, getTimocomAjanlatok } from "@/lib/fuvarozas2/timocom";
import { kalkulatorMegallo } from "@/lib/fuvarozas2/timocom-ajanlat";

export const dynamic = "force-dynamic";

// Timocom ajánlat → WWP (fuvarszervező pult, B út). A „→ WWP" könyvjelző-gomb
// ide nyit #d=… adattal; a befogadó elmenti, és ?id=… címre vált.
// 2026-10-12: a fülsorban „Ajánlat” (2026-12-08 óta „Térkép · Ajánlat”, a 3D térképpel egy lapon). Kiválasztott ajánlat nélkül a kézi
// kalkulátor látszik (a régi /fuvarozas2/kalkulator ide irányít át, a
// ?honnan=…&hova=… az első két megálló — pl. a Tervezés „Kalkulátor ezzel a réssel”).
// 2026-12-09 (Zoltán): a „Merre keress fuvart?” irányai (Q2, 2026-10-17) megszűntek — a Kocsik
// lap „fuvart keresek” és Rés linkje ?honnan=…&hova=… címmel tölti ki a kalkulátort.
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; honnan?: string; hova?: string }> }) {
  const sp = await searchParams;
  const [aktiv, lista, jarmuvek] = await Promise.all([
    sp.id ? getTimocomAjanlat(sp.id) : Promise.resolve(null),
    getTimocomAjanlatok(8),
    getKalkulatorJarmuvek(),
  ]);
  const honnan = sp.honnan ?? "";
  const hova = sp.hova ?? "";

  // 2026-12-08 (Zoltán, „9 · Fele-fele”): a Térkép és az Ajánlat egy lap — balra a 3D térkép,
  // jobbra az Ajánlat. A használati napló alapján a behozó leírása (egyszeri beállítás)
  // csukva indul, és a lista a legutóbbi 8 behozott ajánlat.
  const alatta = (
    <>
      <TimocomBefogado key={aktiv?.id ?? "uj"} vanAktiv />
      <TimocomLista sorok={lista} aktivId={aktiv?.id ?? null} />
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
          felette={sp.id ? <p className="text-sm text-muted-foreground">Ez az ajánlat nem található.</p> : null}
          alatta={alatta}
        />
      )}
    </div>
  );
}

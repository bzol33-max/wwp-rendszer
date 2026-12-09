import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";
import { TerkepAjanlat } from "@/components/fuvarozas2/terkep-ajanlat";
import { TimocomAjanlatKartya, TimocomBefogado } from "@/components/fuvarozas2/timocom";
import { getKalkulatorJarmuvek } from "@/lib/fuvarozas2/kalkulator";
import { getTimocomAjanlat } from "@/lib/fuvarozas2/timocom";
import { kalkulatorMegallo } from "@/lib/fuvarozas2/timocom-ajanlat";

export const dynamic = "force-dynamic";

// Timocom ajánlat → WWP (fuvarszervező pult, B út). A „→ WWP" könyvjelző-gomb
// ide nyit #d=… adattal; a befogadó elmenti, és ?id=… címre vált.
// 2026-10-12: a fülsorban „Ajánlat” (2026-12-08 óta „Térkép · Ajánlat”, a 3D térképpel egy lapon). Kiválasztott ajánlat nélkül a kézi
// kalkulátor látszik (a régi /fuvarozas2/kalkulator ide irányít át, a
// ?honnan=…&hova=… az első két megálló — pl. a Tervezés „Kalkulátor ezzel a réssel”).
// 2026-12-09 (Zoltán): a „Merre keress fuvart?” irányai (Q2, 2026-10-17) megszűntek — a Kocsik
// lap „fuvart keresek” és Rés linkje ?honnan=…&hova=… címmel tölti ki a kalkulátort.
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; honnan?: string; hova?: string; indulas?: string; kocsi?: string }> }) {
  const sp = await searchParams;
  const [aktiv, jarmuvek] = await Promise.all([
    sp.id ? getTimocomAjanlat(sp.id) : Promise.resolve(null),
    getKalkulatorJarmuvek(),
  ]);
  const honnan = sp.honnan ?? "";
  const hova = sp.hova ?? "";

  // 2026-12-08 (Zoltán, „9 · Fele-fele”): a Térkép és az Ajánlat egy lap — balra a 3D térkép,
  // jobbra az Ajánlat. A használati napló alapján a behozó leírása (egyszeri beállítás)
  // csukva indul. 2026-12-09: a „Behozott Timocom-ajánlatok” lista kikerült (a „→ WWP” gomb
  // úgyis rögtön az ajánlatra nyit; a sorok a táblában maradnak, a Tervezés használja őket).
  const alatta = <TimocomBefogado key={aktiv?.id ?? "uj"} vanAktiv />;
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
          felrakasNap={(aktiv.ajanlat.helyek.find((h) => h.tipus === "fel") ?? aktiv.ajanlat.helyek[0])?.datumTol ?? null}
          felette={<TimocomAjanlatKartya sor={aktiv} />}
          alatta={alatta}
        />
      ) : (
        <TerkepAjanlat
          jarmuvek={jarmuvek}
          kalkulatorKulcs={`kezi-${honnan}-${hova}-${sp.indulas ?? ""}`}
          kezdoMegallok={[honnan, hova]}
          kezdoIndulas={sp.indulas ? { hely: sp.indulas.slice(0, 200), kocsi: sp.kocsi?.slice(0, 40) ?? null } : null}
          felette={sp.id ? <p className="text-sm text-muted-foreground">Ez az ajánlat nem található.</p> : null}
          alatta={alatta}
        />
      )}
    </div>
  );
}

import { requireSession } from "@/lib/auth/dal";
import { Fuvarozas2Fulek } from "@/components/fuvarozas2/fulek";

// Térkép fül (2026-12-08, Zoltán): az Útvonaltervező ne külön oldalként nyíljon,
// hanem a Fuvarozás fülsora alatt, mint a Kocsik és a Megbízások. A térkép maga
// változatlanul a public/utvonaltervezo.html (MapLibre 3D, HU-GO, élő GPS, kocsik
// útja, tachó) — itt egy azonos eredetű keretben fut, így minden funkciója és
// API-hívása (bejelentkezett sütivel) ugyanúgy működik. Beágyazva a saját
// „← Fuvarozás” gombja elrejti magát (a fülsor átveszi a szerepét).
export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await requireSession();
  if (!session.can("fuvarozas").view) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-1 text-center">
        <p className="text-sm font-medium">Nincs jogosultságod ehhez az oldalhoz.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Fuvarozas2Fulek aktiv="/fuvarozas2/terkep" cim="Fuvarozás" tomor />
      <iframe
        src="/utvonaltervezo.html"
        title="Útvonaltervező térkép"
        className="h-[calc(100vh-7rem)] min-h-[520px] w-full rounded-xl border-0 shadow-[var(--shadow-card)]"
        allow="fullscreen; clipboard-write"
      />
    </div>
  );
}

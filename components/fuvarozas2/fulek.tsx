import Link from "next/link";
import type { ReactNode } from "react";
import { Settings } from "lucide-react";
import { requireSession } from "@/lib/auth/dal";
import { cn } from "@/lib/utils";
import { FOFULEK, aktivFofulKulcs, type Alful } from "@/lib/fuvarozas2/fulek-szerkezet";

// A Fuvarozás 2 fülsora. Szerver-komponens, mert a jogosultság dönti, mit
// mutat (a `csakFuvarozas` alfülek csak a „fuvarozas" nézési joggal látszanak).
// A fülszerkezet (FOFULEK) és a magyarázata: lib/fuvarozas2/fulek-szerkezet.ts.

const RENDSZER = "/fuvarozas2/rendszer";

export async function Fuvarozas2Fulek({ aktiv, cim, cimNagy = false, tomor = false, kozep, jobb }: {
  aktiv: string; cim?: string; cimNagy?: boolean;
  /** Egysoros mód (Ma + hét lap, 2026-12-03): a főfülek, az alfülek, a `kozep` és a `jobb` tartalom egy sorban, alsó vonal nélkül. */
  tomor?: boolean; kozep?: ReactNode; jobb?: ReactNode;
}) {
  const session = await requireSession();
  const fuvarozas = session.can("fuvarozas").view;
  const rendszer = session.can("rendszer").view || fuvarozas;
  const lathato = (a: Alful) => (a.csakFuvarozas ? fuvarozas : true);

  const fulek = FOFULEK.map((f) => ({ ...f, alfulek: f.alfulek.filter(lathato) })).filter((f) => f.alfulek.length > 0);
  const aktivKulcs = aktivFofulKulcs(fulek, aktiv);
  const aktivFofül = fulek.find((f) => f.kulcs === aktivKulcs) ?? null;
  const alfulek = aktivFofül ? aktivFofül.alfulek : [];

  if (tomor) {
    const ful = "rounded-md px-2.5 py-1 text-sm font-semibold transition-colors";
    return (
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        {cim ? <h1 className="mr-2 text-lg font-bold tracking-tight">{cim}</h1> : null}
        <nav className="flex items-center gap-0.5" aria-label="Fuvarozás">
          {fulek.map((f) => {
            const elso = f.alfulek[0];
            const aktivE = aktivFofül?.kulcs === f.kulcs;
            const Elem = elso.href.endsWith(".html") ? "a" : Link;
            return (
              <Elem key={f.kulcs} href={elso.href} aria-current={aktivE ? "page" : undefined}
                className={cn(ful, aktivE ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                {f.label}
              </Elem>
            );
          })}
        </nav>
        {alfulek.length > 1 ? (
          <nav className="ml-2 flex items-center gap-0.5" aria-label={`${aktivFofül?.label} részei`}>
            {alfulek.map((a) => (
              <Link key={a.href} href={a.href} aria-current={aktiv === a.href ? "page" : undefined}
                className={cn("rounded-full px-3 py-1 text-xs font-medium transition-colors", aktiv === a.href ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                {a.label}
              </Link>
            ))}
          </nav>
        ) : null}
        {kozep ? <div className="ml-2 min-w-0">{kozep}</div> : null}
        <div className="ml-auto flex items-center gap-1.5">
          {jobb}
          {rendszer ? (
            <Link href={RENDSZER} aria-label="Rendszer és beállítások" title="Rendszer és beállítások"
              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Settings className="size-4" aria-hidden />
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 border-b pb-2">
      <nav className="flex flex-wrap items-center gap-1" aria-label="Fuvarozás">
        {cim ? <h1 className={cn("mr-4 tracking-tight", cimNagy ? "text-2xl font-bold" : "text-lg font-semibold")}>{cim}</h1> : null}
        {fulek.map((f) => {
          const elso = f.alfulek[0];
          const aktivE = aktivFofül?.kulcs === f.kulcs;
          // A statikus oldal (….html) nem Next-útvonal: teljes oldalbetöltés kell, előtöltés nélkül.
          const Elem = elso.href.endsWith(".html") ? "a" : Link;
          return (
            <Elem
              key={f.kulcs}
              href={elso.href}
              aria-current={aktivE ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-semibold transition-colors",
                aktivE ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {f.label}
            </Elem>
          );
        })}
        {rendszer ? (
          <Link
            href={RENDSZER}
            aria-label="Rendszer és beállítások"
            title="Rendszer és beállítások"
            aria-current={aktiv === RENDSZER ? "page" : undefined}
            className={cn(
              "ml-auto inline-flex size-9 items-center justify-center rounded-md transition-colors",
              aktiv === RENDSZER ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Settings className="size-4" aria-hidden />
          </Link>
        ) : null}
      </nav>
      {alfulek.length > 1 ? (
        <nav className="flex flex-wrap items-center gap-1" aria-label={`${aktivFofül?.label} részei`}>
          {alfulek.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              aria-current={aktiv === a.href ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                aktiv === a.href ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {a.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}

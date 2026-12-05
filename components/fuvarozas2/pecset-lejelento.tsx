"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { irodaiKovetkezoKesz } from "@/lib/fuvarozas/sofor";
import { cn } from "@/lib/utils";

const helyiMost = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

/**
 * Az üres „Felvétel” / „Lerakás” pecsét helyén: kattintásra kis ablak nappal és órával, „Rögzítem”.
 * Ott jelenthető le, ahol a fuvar látszik (2026-12-05) — nem kell a megbízás lapjára menni.
 * A kártya maga link, ezért az ablak a <body>-ba kerül (portál), a kattintás pedig nem megy tovább a linkre.
 */
export function PecsetLejelento({ fuvarId, tipus, hely, kicsi, keso, betu }: {
  fuvarId: string;
  tipus: "felrako" | "lerako";
  /** A megálló városa a kis ablak címébe. */
  hely?: string | null;
  kicsi?: boolean;
  /** A kártyán: betűs pecsét-négyzet (F / L) a kör helyett (2026-12-05). */
  betu?: string;
  keso?: "nem" | "sarga" | "piros";
}) {
  const [hol, setHol] = useState<{ x: number; y: number } | null>(null);
  const [mikor, setMikor] = useState("");
  const [fut, start] = useTransition();
  const router = useRouter();
  const doboz = useRef<HTMLDivElement>(null);
  const nev = tipus === "felrako" ? "Felvétel" : "Lerakás";

  useEffect(() => {
    if (!hol) return;
    const kint = (e: MouseEvent) => { if (doboz.current && !doboz.current.contains(e.target as Node)) setHol(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setHol(null); };
    const gorget = () => setHol(null);
    document.addEventListener("mousedown", kint);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", gorget, true);
    return () => { document.removeEventListener("mousedown", kint); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", gorget, true); };
  }, [hol]);

  function nyit(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMikor(helyiMost());
    setHol({ x: Math.max(8, Math.min(window.innerWidth - 268, r.right - 260)), y: Math.min(window.innerHeight - 130, r.bottom + 6) });
  }
  function rogzit() {
    start(async () => {
      try {
        const r = await irodaiKovetkezoKesz(fuvarId, tipus, new Date(mikor).toISOString());
        toast.success(r.fuvarLezarva ? "Rögzítve — a fuvar teljesítve." : `${nev} rögzítve: ${r.cim}`);
        setHol(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Nem sikerült rögzíteni.");
      }
    });
  }

  return (
    <>
      <button type="button" onClick={nyit} title={`${nev} lejelentése`} aria-label={`${nev} lejelentése`}
        className={cn("inline-flex shrink-0 items-center justify-center bg-white font-bold leading-none ring-inset transition hover:bg-[#0A84FF] hover:text-white",
          keso === "piros" ? "text-[#d93a2e] ring-[#d93a2e]" : keso === "sarga" ? "text-[#b97a00] ring-[#b97a00]" : "text-[#0A84FF] ring-[#0A84FF]/60",
          betu ? "h-[15px] min-w-4 rounded-[3px] px-0.5 text-[9px] font-extrabold ring-[1.5px]" : cn("rounded-full ring-2", kicsi ? "size-[22px] text-[13px]" : "size-7 text-base"))}>
        {betu ?? "＋"}
      </button>
      {hol ? createPortal(
        <div ref={doboz} role="dialog" aria-label={`${nev} lejelentése`} onClick={(e) => e.stopPropagation()}
          style={{ left: hol.x, top: hol.y }} className="fixed z-50 w-[260px] rounded-xl border border-foreground/10 bg-white p-2.5 text-sm shadow-[0_14px_34px_rgba(10,20,40,.28)]">
          <div className="font-semibold">{nev}<span className="font-normal text-muted-foreground"> · {tipus === "felrako" ? hely ?? "felrakó" : "a soron következő lerakó"}</span></div>
          <input type="datetime-local" autoFocus value={mikor} max={helyiMost()} onChange={(e) => setMikor(e.target.value)}
            className="mt-1.5 h-9 w-full rounded-lg border border-foreground/15 px-2 text-sm tabular-nums" />
          <div className="mt-2 flex justify-end gap-1.5">
            <button type="button" onClick={() => setHol(null)} disabled={fut} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted">Mégse</button>
            <button type="button" onClick={rogzit} disabled={fut || !mikor} className="rounded-lg bg-[#1a8f5a] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">{fut ? "Rögzítem…" : "Rögzítem"}</button>
          </div>
        </div>,
        document.body
      ) : null}
    </>
  );
}

const NAPON = ["vasárnap", "hétfőn", "kedden", "szerdán", "csütörtökön", "pénteken", "szombaton"];
/** „ma”, „tegnap”, különben a hét napja ragozva („pénteken”). */
function mikorSzo(iso: string): string {
  const d = new Date(iso), ma = new Date();
  const nap = (x: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(x);
  if (nap(d) === nap(ma)) return "ma";
  if (nap(d) === nap(new Date(ma.getTime() - 86_400_000))) return "tegnap";
  return NAPON[new Date(`${nap(d)}T12:00:00Z`).getUTCDay()];
}

/** A „Felrakta?” kérdés gombjai a „Rám vár” sorban: egy kattintás a javasolt időponttal, vagy más időpont helyben. */
export function FelraktaGombok({ fuvarId, javasoltIdo }: { fuvarId: string; /** A jelből vett időpont (GPS-állás vége vagy a szállítólevél elkészülte) — ISO. */ javasoltIdo: string }) {
  const [mas, setMas] = useState<string | null>(null);
  const [fut, start] = useTransition();
  const router = useRouter();
  function rogzit(iso: string) {
    start(async () => {
      try {
        const r = await irodaiKovetkezoKesz(fuvarId, "felrako", iso);
        toast.success(`Felrakás rögzítve: ${r.cim}`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Nem sikerült rögzíteni.");
      }
    });
  }
  if (mas != null) {
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        <input type="datetime-local" autoFocus value={mas} max={helyiMost()} onChange={(e) => setMas(e.target.value)} className="h-8 rounded-lg border border-foreground/15 px-2 text-xs tabular-nums" />
        <button type="button" disabled={fut || !mas} onClick={() => rogzit(new Date(mas).toISOString())} className="rounded-lg bg-[#1a8f5a] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">Rögzítem</button>
        <button type="button" disabled={fut} onClick={() => setMas(null)} className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted">Mégse</button>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <button type="button" disabled={fut} onClick={() => rogzit(javasoltIdo)} className="rounded-lg bg-[#1a8f5a] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">
        ✓ Igen, {mikorSzo(javasoltIdo)} felrakta
      </button>
      <button type="button" disabled={fut} onClick={() => setMas(helyiMost())} className="rounded-lg border border-foreground/15 bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-muted">Más időpont…</button>
    </span>
  );
}

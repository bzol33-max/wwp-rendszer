"use client";

// Lenyíló gomb (a „Rám vár” csoportjaihoz): a tartalmat a szerver rendeli, itt csak a nyitás / csukás van.
// Kívülre kattintásra és Esc-re csukódik.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Lenyilo({ gomb, children, className, cimke }: { gomb: ReactNode; children: ReactNode; className?: string; cimke: string }) {
  const [nyitva, setNyitva] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!nyitva) return;
    const kint = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setNyitva(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setNyitva(false); };
    document.addEventListener("mousedown", kint);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", kint); document.removeEventListener("keydown", esc); };
  }, [nyitva]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={nyitva} aria-label={cimke} onClick={() => setNyitva((x) => !x)} className={className}>
        {gomb} <span aria-hidden className="text-[10px]">{nyitva ? "▴" : "▾"}</span>
      </button>
      <div hidden={!nyitva} className={cn("absolute left-0 top-full z-30 mt-1.5 flex max-h-[70vh] w-[min(460px,90vw)] flex-col gap-1.5 overflow-y-auto rounded-xl bg-white p-2 shadow-[0_12px_28px_rgba(20,30,50,.22)] ring-1 ring-foreground/15")}>
        {children}
      </div>
    </div>
  );
}

"use client";

// Ma + hét lap: az oszlopok alatti panel fülei — Ajánlatok · Rés (2026-12-03: a
// „Most dönts” fül megszűnt, a teendők a lap tetején, a „Rám vár” sávban vannak).
// A tartalmat a szerver rendeli, itt csak a fülváltás van. Csak Fuvarozás-joggal látszik.

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PanelFul = "ajanlat" | "res";

export function MaHetPanel({ kezdo, ajanlat, res, ajanlatDb, resDb }: {
  kezdo: PanelFul;
  ajanlat: ReactNode;
  res: ReactNode;
  ajanlatDb: number;
  resDb: number;
}) {
  const [ful, setFul] = useState<PanelFul>(kezdo);
  const fulek: { k: PanelFul; cimke: string; db: number; tartalom: ReactNode }[] = [
    { k: "ajanlat", cimke: "Ajánlatok", db: ajanlatDb, tartalom: ajanlat },
    { k: "res", cimke: "Rés", db: resDb, tartalom: res },
  ];
  return (
    <aside className="flex max-h-[80vh] min-h-0 flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-card)]" aria-label="Ajánlatok és rések">
      <div className="flex shrink-0 gap-1 border-b border-foreground/10 p-2" role="tablist" aria-label="Panel">
        {fulek.map((f) => (
          <button
            key={f.k}
            type="button"
            role="tab"
            id={`ma-het-ful-${f.k}`}
            aria-selected={ful === f.k}
            aria-controls={`ma-het-tartalom-${f.k}`}
            onClick={() => setFul(f.k)}
            className={cn(
              "flex h-9 flex-1 items-center sm:max-w-[220px] justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors",
              ful === f.k ? "bg-primary text-primary-foreground shadow-[var(--glow-primary)] [background-image:var(--grad-primary)]" : "text-[#6E6E73] hover:bg-muted"
            )}
          >
            {f.cimke}
            {f.k === "res" || f.db > 0 ? (
              <span className={cn("rounded-full px-1.5 text-xs font-semibold tabular-nums", ful === f.k ? "bg-white/25" : "bg-muted")}>{f.db}</span>
            ) : null}
          </button>
        ))}
      </div>
      {fulek.map((f) => (
        <div
          key={f.k}
          role="tabpanel"
          id={`ma-het-tartalom-${f.k}`}
          aria-labelledby={`ma-het-ful-${f.k}`}
          hidden={ful !== f.k}
          className="min-h-0 flex-1 overflow-y-auto p-3"
        >
          {f.tartalom}
        </div>
      ))}
    </aside>
  );
}

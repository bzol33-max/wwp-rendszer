"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// IDEIGLENES (2026-12-08): a Térkép + Ajánlat tervek közt ← → billentyűvel lapoz.
// Szövegmezőben gépelés közben nem lapoz.
export function TervLapozo({ elozo, kovetkezo }: { elozo: string; kovetkezo: string }) {
  const router = useRouter();
  useEffect(() => {
    function le(e: KeyboardEvent) {
      const c = e.target as HTMLElement | null;
      if (c && (c.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(c.tagName))) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowLeft") router.push(elozo);
      else if (e.key === "ArrowRight") router.push(kovetkezo);
    }
    window.addEventListener("keydown", le);
    return () => window.removeEventListener("keydown", le);
  }, [router, elozo, kovetkezo]);
  return null;
}

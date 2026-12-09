"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { KozosKalkulator } from "@/components/fuvarozas2/kozos-kalkulator";

type Megallo = { label: string; lat: number; lon: number };

// Térkép · Ajánlat lap (2026-12-08, Zoltán: a „9 · Fele-fele” terv). Balra a 3D
// Útvonaltervező (public/utvonaltervezo.html?beagyazva=1, azonos eredetű keretben),
// jobbra az Ajánlat. A kalkulátor kijelölt útvonalát postMessage-dzsel adjuk át: a
// térkép ugyanazzal a HU-GO-val (J5) számol és rajzol — így megmarad a szakaszok
// tábla, az üres km radar, a lejátszó, a tachó és a kocsik élő útja is.
export function TerkepAjanlat({ jarmuvek, kezdoMegallok, felrakasNap = null, kezdoIndulas = null, kalkulatorKulcs, felette, alatta }: {
  jarmuvek: { kod: string; cimke: string }[];
  kezdoMegallok: string[];
  /** A behozott ajánlat felrakási napja — az indulási javaslathoz. */
  felrakasNap?: string | null;
  /** A Kocsik lap „fuvart keresek” linkjéből: honnan indul a kocsi, és melyik. */
  kezdoIndulas?: { hely: string; kocsi: string | null } | null;
  kalkulatorKulcs: string;
  /** A kalkulátor fölött (pl. a kiválasztott Timocom-ajánlat kártyája). */
  felette?: ReactNode;
  /** A kalkulátor alatt (Merre keress, ajánlat behozása, legutóbbi ajánlatok). */
  alatta?: ReactNode;
}) {
  const keret = useRef<HTMLIFrameElement>(null);
  const utolso = useRef<{ megallok: Megallo[]; ures: boolean[] } | null>(null);

  const kuld = useCallback(() => {
    const w = keret.current?.contentWindow;
    if (w && utolso.current) w.postMessage({ tipus: "wwp-utvonal", ...utolso.current }, window.location.origin);
  }, []);

  // A térkép betöltéskor jelez („wwp-terkep-kesz”) — akkor újraküldjük az utolsó útvonalat.
  useEffect(() => {
    function fogad(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== keret.current?.contentWindow) return;
      if ((e.data as { tipus?: string } | null)?.tipus === "wwp-terkep-kesz") kuld();
    }
    window.addEventListener("message", fogad);
    return () => window.removeEventListener("message", fogad);
  }, [kuld]);

  const onKijelolt = useCallback((megallok: Megallo[], ures: boolean[]) => { utolso.current = { megallok, ures }; kuld(); }, [kuld]);

  return (
    <div className="grid gap-3 lg:h-[calc(100vh-7rem)] lg:min-h-[560px] lg:grid-cols-2">
      <iframe
        ref={keret}
        src="/utvonaltervezo.html?beagyazva=1"
        title="Útvonaltervező térkép"
        className="h-[70vh] w-full rounded-xl border-0 shadow-[var(--shadow-card)] lg:h-full"
        allow="fullscreen; clipboard-write"
      />
      <div className="ajanlat-panel flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1">
        {felette}
        <KozosKalkulator key={kalkulatorKulcs} jarmuvek={jarmuvek} kezdoMegallok={kezdoMegallok} felrakasNap={felrakasNap} kezdoIndulas={kezdoIndulas} onKijelolt={onKijelolt} />
        {alatta}
      </div>
    </div>
  );
}

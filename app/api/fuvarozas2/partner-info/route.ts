import { NextResponse, type NextRequest } from "next/server";
import { requireViewPermission } from "@/lib/auth/require-permission";
import { getPartnerMegbizasok, getPartnerek, type Partner } from "@/lib/fuvarozas2/partnerek";
import { query } from "@/lib/db";
import { SOR_SQL } from "@/lib/megbizasok/repo";
import type { MegbizasSor } from "@/lib/fuvarozas2/megbizasok";
import { normalizaltCegKulcs } from "@/lib/fuvarozas/fuvar-constants";
import { partnerEgyezik } from "@/lib/fuvarozas/szamla-parositas";
import { celSorai, type AdatlapCel, type CsoportMegbizas } from "@/lib/fuvarozas2/partner-info";

/**
 * A Megbízások kereső adatlapja (2026-12-07, „05 · Sötét fejsáv”; este:
 * „mindenre ez a részletes adatlap jöjjön be”). Csak olvas.
 *
 * - `?id=` — egy partner adatai, kapcsolattartói, mutatói és eddigi
 *   megbízásai: ugyanaz, amit a Partnerek oldal mutat (getPartnerek /
 *   getPartnerMegbizasok).
 * - `?nev=` — egy cégnév. Ha egy partner nevére / névváltozatára illik
 *   (pontosan, vagy a számla-párosítás névegyezése szerint egyetlen
 *   partnerre), az ő adatlapja jön; különben a névre szóló megbízások
 *   (megbízó vagy saját fuvar „kitől” mezője).
 * - `?varos=` / `?kocsi=` — a városon áthaladó, ill. a kocsi megbízásai,
 *   ugyanabból a sorforrásból (SOR_SQL, utolsó 3000), amit a Megbízások oldal
 *   keresője használ.
 *
 * Jog: a "fuvarozas" modul megtekintése (a kapcsolattartók telefonszáma miatt
 * a sofőri saját-fuvar jog nem elég).
 */
export const dynamic = "force-dynamic";

function partnerValasz(p: Partner, megbizasok: Awaited<ReturnType<typeof getPartnerMegbizasok>>) {
  return {
    tipus: "partner" as const,
    partner: {
      id: p.id, nev: p.nev, nevvaltozatok: p.nevvaltozatok, adoszam: p.adoszam, szekhely: p.szekhely,
      szamlazasi_email: p.szamlazasi_email, fizetesi_hatarido_nap: p.fizetesi_hatarido_nap,
      kapcsolatok: p.kapcsolatok, forgalom: p.forgalom, kmDij: p.kmDij,
      rakodasFelrako: p.rakodasFelrako, rakodasLerako: p.rakodasLerako,
      fizetesNap: p.fizetesNap, nyitottSzamla: p.nyitottSzamla,
      megbizas_db: p.megbizas_db, utolso_megbizas: p.utolso_megbizas, megjegyzes: p.megjegyzes,
    },
    megbizasok: megbizasok.map((m) => ({
      id: m.id, datum: m.datum, felrako: m.felrako, lerako: m.lerako, rakott_km: m.rakott_km,
      fuvardij: m.fuvardij, penznem: m.penznem, szamla_szam: m.szamla_szam, fizetve: m.fizetve,
    })),
  };
}

/** Cégnévből partner: előbb pontos (normalizált) egyezés a névre / névváltozatra, utána a névegyezés, ha csak egy partnerre illik. */
function partnerNevbol(partnerek: Partner[], nev: string): Partner | null {
  const k = normalizaltCegKulcs(nev);
  const pontos = partnerek.find((p) => [p.nev, ...p.nevvaltozatok].some((n) => normalizaltCegKulcs(n) === k));
  if (pontos) return pontos;
  const laza = partnerek.filter((p) => partnerEgyezik(nev, [p.nev, ...p.nevvaltozatok]));
  return laza.length === 1 ? laza[0] : null;
}

export async function GET(req: NextRequest) {
  try {
    await requireViewPermission("fuvarozas");
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err;
    return NextResponse.json({ hiba: "Nincs jogosultságod a partner adataihoz." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const id = sp.get("id");
  const nev = sp.get("nev")?.trim();
  const varos = sp.get("varos")?.trim();
  const kocsi = sp.get("kocsi")?.trim();

  if (id != null) {
    if (!/^\d+$/.test(id)) return NextResponse.json({ hiba: "Hibás partner-azonosító." }, { status: 400 });
    const [partnerek, megbizasok] = await Promise.all([getPartnerek(), getPartnerMegbizasok(id)]);
    const p = partnerek.find((x) => x.id === id);
    if (!p) return NextResponse.json({ hiba: "Nincs ilyen partner." }, { status: 404 });
    return NextResponse.json(partnerValasz(p, megbizasok));
  }

  if ((nev ?? varos ?? kocsi ?? "").length > 120) return NextResponse.json({ hiba: "Túl hosszú keresés." }, { status: 400 });
  let cel: AdatlapCel;
  if (nev) {
    const p = partnerNevbol(await getPartnerek(), nev);
    if (p) return NextResponse.json(partnerValasz(p, await getPartnerMegbizasok(p.id)));
    cel = { tipus: "nev", nev };
  } else if (varos) cel = { tipus: "varos", nev: varos };
  else if (kocsi) cel = { tipus: "kocsi", kod: kocsi, cimke: kocsi };
  else return NextResponse.json({ hiba: "Hiányzik, mire kérsz adatlapot." }, { status: 400 });

  const sorok = await query<MegbizasSor>(
    `${SOR_SQL} where m.allapot is not null and m.torolt_at is null order by coalesce(m.lerakas_datum, m.datum) desc, m.id desc limit 3000`
  );
  const megbizasok: CsoportMegbizas[] = celSorai(sorok, cel).map((s) => ({
    id: s.id, datum: s.lerakas_nap ?? s.felrakas_nap, felrako: s.felrako, lerako: s.lerako, rakott_km: s.rakott_km,
    fuvardij: s.fuvardij == null ? null : Number(s.fuvardij), penznem: s.fuvardij_penznem || "Ft", szamla_szam: s.szamla_szam, fizetve: null,
    partner_id: s.partner_id, ceg: (s.partner_nev ?? s.kitol)?.trim() || "?",
    jarmu_kod: s.jarmu_kod, jelleg: s.jelleg,
  }));
  return NextResponse.json({ tipus: "csoport", megbizasok });
}

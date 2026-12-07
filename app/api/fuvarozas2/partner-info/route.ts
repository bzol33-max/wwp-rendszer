import { NextResponse, type NextRequest } from "next/server";
import { requireViewPermission } from "@/lib/auth/require-permission";
import { getPartnerMegbizasok, getPartnerek } from "@/lib/fuvarozas2/partnerek";

/**
 * A Megbízások kereső info-panelje (2026-12-07, „05 · Sötét fejsáv”): egy
 * partner adatai, kapcsolattartói, mutatói és eddigi megbízásai. Csak olvas;
 * ugyanaz az adat, amit a Partnerek oldal mutat (getPartnerek /
 * getPartnerMegbizasok), új lekérdezés nélkül.
 *
 * Jog: a "fuvarozas" modul megtekintése (a kapcsolattartók telefonszáma miatt
 * a sofőri saját-fuvar jog nem elég).
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireViewPermission("fuvarozas");
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err;
    return NextResponse.json({ hiba: "Nincs jogosultságod a partner adataihoz." }, { status: 403 });
  }
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return NextResponse.json({ hiba: "Hibás partner-azonosító." }, { status: 400 });
  const [partnerek, megbizasok] = await Promise.all([getPartnerek(), getPartnerMegbizasok(id)]);
  const p = partnerek.find((x) => x.id === id);
  if (!p) return NextResponse.json({ hiba: "Nincs ilyen partner." }, { status: 404 });
  return NextResponse.json({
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
  });
}

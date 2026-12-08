"use server";

// Fuvarozás 2 — partner-törzs (2.1) és az E5 kézi rendezés: névváltozatok
// összevonása. Az összevonás a megbízásokat és a kapcsolatokat a megtartott
// partnerre írja át, a beolvasztott partner nevét a nevvaltozatok-ba teszi
// (a jövőbeli import így már pontos kulccsal talál), és naplóz.

import { pool, query } from "@/lib/db";
import { requireSession } from "@/lib/auth/dal";
import { requireAnyViewPermission, requireEditPermission } from "@/lib/auth/require-permission";
import { normalizaltCegKulcs, sajatCegunkE } from "@/lib/fuvarozas/fuvar-constants";
import { partnerEgyezik } from "@/lib/fuvarozas/szamla-parositas";
import { JAVASLAT_MEZOK, type JavaslatMezo } from "@/lib/fuvarozas2/partner-javaslat-alap";
import { futtatPartnerKitoltest } from "@/lib/fuvarozas2/partner-kitoltes";
import { futtatPartnerJavaslatokat } from "@/lib/fuvarozas2/partner-javaslat";
import { szamlazzImportTerv, type ImportPartner, type ImportTerv } from "@/lib/fuvarozas2/partner-szamlazz-alap";

/** Nyitott javaslat a partner egy hiányzó adatára (lásd lib/fuvarozas2/partner-javaslat.ts). */
export type PartnerAdatJavaslat = {
  id: string;
  partner_id: string;
  mezo: JavaslatMezo;
  ertek: string;
  forras: string;
  forras_leiras: string | null;
};

export type Partner = {
  id: string;
  nev: string;
  nev_kulcs: string;
  nevvaltozatok: string[];
  adoszam: string | null;
  szekhely: string | null;
  szamlazasi_cim: string | null;
  postazasi_cim: string | null;
  szamlazasi_email: string | null;
  fizetesi_hatarido_nap: number | null;
  papir_bekuldesi_hatarido_nap: number | null;
  szamlan_kert_szam: string;
  sablon_azonosito: string | null;
  szamla_email_nem_kell: boolean;
  posta_nem_kell: boolean;
  megbizas_pdf_csatolva: boolean;
  email_domainek: string[];
  megjegyzes: string | null;
  megbizas_db: number;
  utolso_megbizas: string | null;
  /** Van (nem törölt) bérfuvar-megbízása — ő a számlázandó megbízó; a többi saját fuvar partnere. */
  berfuvar: boolean;
  /** Saját fuvarok száma, ahol ő a partner (címzett vagy feladó), és ebből hánynak van párosított szállítólevele. */
  sajat_db: number;
  szallitolevel_db: number;
  /** Saját fuvarok, ahol a lerakó a mi telephelyünk (Szakoly, Balkány, Nyíregyháza Tünde út): tőle hozunk árut — beszállító. */
  beszallito_db: number;
  /** Hivatkozások összesen (megbízás töröltekkel, kapcsolat, radar, pontszám): 0 = törölhető helymaradvány. */
  hivatkozas_db: number;
  /**
   * Saját fuvar VEVŐJE (2026-11-18, tulajdonos): akinek saját árut (raklap,
   * gitterbox) szállítunk — van saját fuvarja ÉS a nevére szóló raklap-számlánk
   * (szamla.kategoria = 'raklap'). A szállítólevél csak bizonylat, nem feltétel
   * (Solinvest #88: számla van, szállítólevél nem lett importálva). A bérfuvarok
   * rakodóhelyei (Coca-Cola, Bonduelle…) nem azok.
   */
  sajatVevo: boolean;
  /** Saját fuvar beszállítója: van saját fuvar, ahol tőle a mi telephelyünkre hoztunk. (Bejövő számla a rendszerben nincs, ezért csak a fuvar a feltétel.) */
  sajatBeszallito: boolean;
  /** A nevére kiállított raklap-számláink (Számlázz.hu, nem sztornó): darab és bruttó összeg pénznemenként. */
  raklapSzamla: { db: number; osszeg: number; penznem: string }[];
  /**
   * Kapcsolattartók, a leggyakoribb elöl: akik a megbízásokat küldik (Levelek,
   * fuvar_level feladói) és a Kapcsolatok törzs (fuvar_kapcsolatok, név szerint is párosítva).
   */
  kapcsolatok: { nev: string | null; telefon: string | null; email: string | null; levelDb?: number }[];
  /** A nem törölt bérfuvar-megbízások díja pénznemenként (a „mennyit dolgoztunk neki”). */
  forgalom: { penznem: string; osszeg: number }[];
  /**
   * Átlag km-díj pénznemenként (2026-11-17): a fuvardíj ÷ a HU-GO szerinti
   * rakott km (rakott-km.ts), csak azokon a bérfuvarokon, ahol mindkettő
   * megvan — ugyanaz a képlet, mint a Ma oldal km-díj csempéjéé.
   * munka = hány munkából számolva (a többinek még nincs km-e).
   */
  kmDij: { penznem: string; perKm: number; munka: number }[];
  /** Tanult rakodási idő percben, a megállókon mért érkezés→távozás mediánja. */
  rakodasFelrako: { perc: number; minta: number } | null;
  rakodasLerako: { perc: number; minta: number } | null;
  /**
   * Tényleges fizetési fegyelem (2026-11-17, Partnerek V2d): a megbízásaihoz
   * párosított számlák kiállítás→jóváírás napjainak átlaga, és a még nyitott
   * (nem fizetett, nem sztornó) számlák darab/összeg, ebből hány lejárt.
   */
  fizetesNap: { atlag: number; minta: number } | null;
  nyitottSzamla: { db: number; osszeg: number; penznem: string; lejart: number }[];
};

/** Egy partner egy megbízása a partnerlapon (V2d): viszonylat, díj, km-díj, számla, Drive-irat. */
export type PartnerMegbizas = {
  id: string;
  datum: string | null;
  allapot: string;
  jelleg: string;
  felrako: string | null;
  lerako: string | null;
  rakott_km: number | null;
  fuvardij: number | null;
  penznem: string;
  hivatkozas: string | null;
  szamla_szam: string | null;
  drive_url: string | null;
  fizetve: boolean | null;
  fizetve_datum: string | null;
  fizetesi_hatarido: string | null;
};

/** A partner összes (nem törölt) megbízása, legújabb elöl — a partnerlap táblája. */
export async function getPartnerMegbizasok(partnerId: string): Promise<PartnerMegbizas[]> {
  await requireAnyViewPermission(["fuvarozas", "elszamolas"]);
  if (!/^\d+$/.test(partnerId)) return [];
  return query<PartnerMegbizas>(
    `select m.id::text, to_char(m.datum, 'YYYY-MM-DD') as datum, m.allapot, m.jelleg,
       coalesce((select coalesce(nullif(g.telepules, ''), g.cim_nyers) from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'felrako' order by g.sorszam limit 1), m.felrako) as felrako,
       coalesce((select coalesce(nullif(g.telepules, ''), g.cim_nyers) from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'lerako' order by g.sorszam desc limit 1), m.lerako) as lerako,
       m.rakott_km::float8 as rakott_km, m.fuvardij::float8 as fuvardij, coalesce(nullif(m.fuvardij_penznem, ''), 'Ft') as penznem,
       coalesce(m.hivatkozas_kanonikus, m.pozicioszam, m.reise_id) as hivatkozas,
       coalesce(e.szamla_szam, m.szamla_szam) as szamla_szam,
       coalesce(m.dokumentum_url,
         (select d.dokumentum_url from fuvar_dokumentumok d where d.fuvar_id = m.id and d.tipus = 'megbizas' and d.dokumentum_url is not null order by d.created_at limit 1),
         case when m.drive_file_id is not null then 'https://drive.google.com/file/d/' || m.drive_file_id || '/view' end) as drive_url,
       s.fizetve, to_char(s.fizetve_datum at time zone 'Europe/Budapest', 'YYYY-MM-DD') as fizetve_datum,
       to_char(s.fizetesi_hatarido, 'YYYY-MM-DD') as fizetesi_hatarido
     from fuvar_megbizasok m
     left join fuvar_elszamolas e on e.megbizas_id = m.id
     left join lateral (select s.fizetve, s.fizetve_datum, s.fizetesi_hatarido from szamla s
        where s.szamlaszam = coalesce(e.szamla_szam, m.szamla_szam) and not s.sztorno and not s.sztornozva order by s.id desc limit 1) s on true
     where m.partner_id = $1::bigint and m.torolt_at is null
     order by m.datum desc nulls last, m.id desc limit 300`,
    [partnerId]
  );
}

export async function getPartnerek(): Promise<Partner[]> {
  await requireAnyViewPermission(["fuvarozas", "elszamolas"]);
  const [alap, kapcsolatok, levelezok, forgalom, rakodas, kmDij, szamlak, raklapSzamlak] = await Promise.all([
    getPartnerAlap(),
    query<{ partner_id: string | null; ceg: string; nev: string | null; telefon: string | null; email: string | null }>(
      `select partner_id::text, ceg, kapcsolattarto as nev, telefon, email from fuvar_kapcsolatok order by id`
    ).catch(() => []),
    // A megbízást küldő emberek: feladó név + cím, partnerhez kötve vagy a domain alapján.
    query<{ partner_id: string | null; domain: string | null; nev: string | null; email: string; db: number }>(
      `select partner_id::text, lower(felado_domain) as domain, max(felado_nev) as nev, lower(felado) as email, count(*)::int as db
       from fuvar_level
       where coalesce(kezi_osztaly, osztaly) in ('megbizas', 'modositas', 'adatkeres', 'okmanykeres', 'papirok', 'fizetes')
       group by 1, 2, 4 order by db desc`
    ).catch(() => []),
    query<{ partner_id: string; penznem: string; osszeg: number }>(
      `select partner_id::text, coalesce(nullif(fuvardij_penznem, ''), 'Ft') as penznem, sum(fuvardij)::float as osszeg
       from fuvar_megbizasok where partner_id is not null and torolt_at is null and jelleg = 'ber' and fuvardij > 0
       group by 1, 2`
    ).catch(() => []),
    query<{ partner_id: string; tipus: string; percek: number[] }>(
      `select m.partner_id::text, g.tipus,
         array_agg(extract(epoch from (g.gps_tavozas - g.gps_erkezes)) / 60) as percek
       from fuvar_megallok g join fuvar_megbizasok m on m.id = g.megbizas_id
       where m.partner_id is not null and g.gps_erkezes is not null and g.gps_tavozas > g.gps_erkezes
       group by 1, 2`
    ),
    query<{ partner_id: string; penznem: string; per_km: number; munka: number }>(
      `select partner_id::text, coalesce(nullif(fuvardij_penznem, ''), 'Ft') as penznem,
         (sum(fuvardij) / nullif(sum(rakott_km), 0))::float8 as per_km, count(*)::int as munka
       from fuvar_megbizasok
       where partner_id is not null and torolt_at is null and jelleg = 'ber' and fuvardij > 0 and rakott_km > 0
       group by 1, 2`
    ).catch(() => []),
    // Fizetési fegyelem a párosított számlákból: kiállítás→jóváírás nap átlaga,
    // és a nyitott (nem fizetett) számlák pénznemenként, ebből hány lejárt.
    query<{ partner_id: string; penznem: string; nyitott_db: number; nyitott_osszeg: number; lejart_db: number; fizetes_nap: number | null; fizetes_minta: number }>(
      `select m.partner_id::text, s.penznem,
         count(*) filter (where not s.fizetve)::int as nyitott_db,
         -- Nettó (2026-12-08, lib/fuvarozas/afa.ts): a nyitott bruttó a számla nettó/bruttó arányával.
         coalesce(sum((s.brutto + coalesce(s.helyesbites_osszeg, 0)) * coalesce(s.netto / nullif(s.brutto, 0), 1)) filter (where not s.fizetve), 0)::float8 as nyitott_osszeg,
         count(*) filter (where not s.fizetve and s.fizetesi_hatarido < current_date)::int as lejart_db,
         avg((s.fizetve_datum at time zone 'Europe/Budapest')::date - s.kiallitas_datum) filter (where s.fizetve and s.fizetve_datum is not null)::float8 as fizetes_nap,
         count(*) filter (where s.fizetve and s.fizetve_datum is not null)::int as fizetes_minta
       from fuvar_megbizasok m
       left join fuvar_elszamolas e on e.megbizas_id = m.id
       join szamla s on s.szamlaszam = coalesce(e.szamla_szam, m.szamla_szam) and not s.sztorno and not s.sztornozva
       where m.partner_id is not null and m.torolt_at is null
       group by 1, 2`
    ).catch(() => []),
    // A saját értékesítés számlái vevőnként — a vevő a partnerhez név szerint párosul (partnerEgyezik).
    query<{ vevo_nev: string; penznem: string; db: number; osszeg: number }>(
      `select vevo_nev, coalesce(nullif(penznem, ''), 'Ft') as penznem, count(*)::int as db,
         sum(brutto + coalesce(helyesbites_osszeg, 0))::float8 as osszeg
       from szamla where kategoria = 'raklap' and not sztorno and not sztornozva and vevo_nev is not null
       group by 1, 2`
    ).catch(() => []),
  ]);
  const median = (sorok: { percek: number[] } | undefined) => {
    if (!sorok) return null;
    const e = (sorok.percek ?? []).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n < 600).sort((a, b) => a - b);
    return e.length >= 3 ? { perc: Math.round(e[Math.floor(e.length / 2)]), minta: e.length } : null;
  };
  const SZABAD_DOMAIN = /^(gmail|freemail|t-online|citromail|yahoo|hotmail|outlook|icloud)\./;
  const kapcsolatai = (p: PartnerAlap): Partner["kapcsolatok"] => {
    const nevek = [p.nev, ...p.nevvaltozatok];
    // A cég saját domainjei: a megadott e-mail-domainek és a számlázási e-mail domainje (ingyenes postafiók nem).
    const domainek = new Set([...p.email_domainek, ...(p.szamlazasi_email ?? "").split(/[,;]\s*/).map((e) => e.split("@")[1] ?? "")]
      .map((d) => d.trim().toLowerCase()).filter((d) => d && !SZABAD_DOMAIN.test(d)));
    const ki: Partner["kapcsolatok"] = [];
    const lattuk = new Set<string>();
    for (const l of levelezok) {
      if (l.partner_id !== p.id && !(l.partner_id == null && l.domain && domainek.has(l.domain))) continue;
      if (/well-?worn|noreply|no-reply|timocom|notification/.test(l.email) || lattuk.has(l.email)) continue;
      lattuk.add(l.email);
      ki.push({ nev: l.nev?.replace(/^"|"$/g, "") || null, telefon: null, email: l.email, levelDb: l.db });
    }
    for (const k of kapcsolatok) {
      if (k.partner_id !== p.id && !(k.partner_id == null && partnerEgyezik(k.ceg, nevek))) continue;
      const kulcs = (k.email ?? k.nev ?? k.telefon ?? "").toLowerCase();
      const megvan = ki.find((x) => (k.email && x.email === k.email.toLowerCase()) || (k.nev && x.nev?.toLowerCase() === k.nev.toLowerCase()));
      if (megvan) { megvan.telefon ??= k.telefon; megvan.nev ??= k.nev; continue; }
      if (!kulcs || lattuk.has(kulcs)) continue;
      lattuk.add(kulcs);
      ki.push({ nev: k.nev, telefon: k.telefon, email: k.email });
    }
    return ki;
  };
  const raklapSzamlai = (p: PartnerAlap) => {
    const nevek = [p.nev, ...p.nevvaltozatok];
    const ossz = new Map<string, { db: number; osszeg: number; penznem: string }>();
    for (const r of raklapSzamlak) {
      if (!partnerEgyezik(r.vevo_nev, nevek)) continue;
      const e = ossz.get(r.penznem) ?? { db: 0, osszeg: 0, penznem: r.penznem };
      e.db += r.db; e.osszeg += Number(r.osszeg);
      ossz.set(r.penznem, e);
    }
    return [...ossz.values()];
  };
  return alap.map((p) => ({
    ...p,
    kapcsolatok: kapcsolatai(p),
    forgalom: forgalom.filter((f) => f.partner_id === p.id).map(({ penznem, osszeg }) => ({ penznem, osszeg })),
    kmDij: kmDij.filter((k) => k.partner_id === p.id && k.per_km != null).map((k) => ({ penznem: k.penznem, perKm: Number(k.per_km), munka: k.munka })),
    rakodasFelrako: median(rakodas.find((r) => r.partner_id === p.id && r.tipus === "felrako")),
    rakodasLerako: median(rakodas.find((r) => r.partner_id === p.id && r.tipus === "lerako")),
    fizetesNap: (() => {
      const sz = szamlak.filter((s) => s.partner_id === p.id && s.fizetes_minta > 0 && s.fizetes_nap != null);
      const minta = sz.reduce((n, s) => n + s.fizetes_minta, 0);
      return minta > 0 ? { atlag: Math.round(sz.reduce((n, s) => n + Number(s.fizetes_nap) * s.fizetes_minta, 0) / minta), minta } : null;
    })(),
    nyitottSzamla: szamlak.filter((s) => s.partner_id === p.id && s.nyitott_db > 0).map((s) => ({ db: s.nyitott_db, osszeg: Number(s.nyitott_osszeg), penznem: s.penznem, lejart: s.lejart_db })),
    raklapSzamla: raklapSzamlai(p),
    sajatVevo: p.sajat_db > 0 && raklapSzamlai(p).length > 0,
    // A saját cégünk és a „telephelyek közti” bejegyzés nem beszállító.
    sajatBeszallito: p.beszallito_db > 0 && !sajatCegunkE(p.nev) && !/telephely/i.test(p.nev),
  }));
}

type PartnerAlap = Omit<Partner, "kapcsolatok" | "forgalom" | "kmDij" | "rakodasFelrako" | "rakodasLerako" | "fizetesNap" | "nyitottSzamla" | "raklapSzamla" | "sajatVevo" | "sajatBeszallito">;

/** A mi telephelyeink a lerakó szövegében (SQL regex, ékezet nélkül is): Szakoly, Balkány, Nyíregyháza Tünde út 20/A. */
const SAJAT_TELEPHELY_RE = "(szakoly|balk[aá]ny|t[uü]nde\\s*(u|ut|út|utca)\\.?\\s*20)";

async function getPartnerAlap(): Promise<PartnerAlap[]> {
  return query<PartnerAlap>(
    `select p.id::text, p.nev, p.nev_kulcs, p.nevvaltozatok, p.adoszam, p.szekhely, p.szamlazasi_cim, p.postazasi_cim, p.szamlazasi_email,
       p.fizetesi_hatarido_nap, p.papir_bekuldesi_hatarido_nap, p.szamlan_kert_szam, p.sablon_azonosito,
       p.szamla_email_nem_kell, p.posta_nem_kell, p.megbizas_pdf_csatolva, p.email_domainek, p.megjegyzes,
       (select count(*) from fuvar_megbizasok m where m.partner_id = p.id and m.torolt_at is null)::int as megbizas_db,
       (select to_char(max(m.datum), 'YYYY-MM-DD') from fuvar_megbizasok m where m.partner_id = p.id) as utolso_megbizas,
       coalesce((select bool_or(m.jelleg = 'ber') from fuvar_megbizasok m where m.partner_id = p.id and m.torolt_at is null), false) as berfuvar,
       (select count(*) from fuvar_megbizasok m where m.partner_id = p.id and m.torolt_at is null and m.jelleg = 'sajat')::int as sajat_db,
       (select count(*) from szallitolevel_import s join fuvar_megbizasok m on m.id = s.megbizas_id
         where m.partner_id = p.id and m.torolt_at is null and m.jelleg = 'sajat' and s.parositas_allapot = 'parositva')::int as szallitolevel_db,
       (select count(*) from fuvar_megbizasok m where m.partner_id = p.id and m.torolt_at is null and m.jelleg = 'sajat'
         and coalesce((select g.cim_nyers from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'lerako' order by g.sorszam desc limit 1), m.lerako) ~* '${SAJAT_TELEPHELY_RE}'
         and not coalesce((select g.cim_nyers from fuvar_megallok g where g.megbizas_id = m.id and g.tipus = 'felrako' order by g.sorszam limit 1), m.felrako) ~* '${SAJAT_TELEPHELY_RE}')::int as beszallito_db,
       ((select count(*) from fuvar_megbizasok m where m.partner_id = p.id)
        + (select count(*) from fuvar_kapcsolatok k where k.partner_id = p.id)
        + (select count(*) from radar_kiiras r where r.partner_id = p.id))::int as hivatkozas_db
     from fuvar_partnerek p
     order by megbizas_db desc, p.nev`
  );
}

/** Összevonási javaslatok: ugyanaz a rövidített kulcs (cégforma és írásjelek nélkül), vagy az egyik a másik előtagja. */
export async function getOsszevonasJavaslatok(): Promise<{ a: Partner; b: Partner; indok: string }[]> {
  const partnerek = await getPartnerek();
  const rovid = (k: string) => k.replace(/(kft|zrt|bt|nyrt|ev|gmbh|sro|srl|ltd|kkt)$/g, "").replace(/[^a-z0-9]/g, "");
  const out: { a: Partner; b: Partner; indok: string }[] = [];
  for (let i = 0; i < partnerek.length; i++) {
    for (let j = i + 1; j < partnerek.length; j++) {
      const a = partnerek[i], b = partnerek[j];
      const ra = rovid(a.nev_kulcs), rb = rovid(b.nev_kulcs);
      if (!ra || !rb) continue;
      if (ra === rb) out.push({ a, b, indok: "ugyanaz a név cégforma nélkül" });
      else if ((ra.length >= 6 && rb.startsWith(ra)) || (rb.length >= 6 && ra.startsWith(rb))) out.push({ a, b, indok: "az egyik a másik rövidítése" });
    }
  }
  return out;
}

/**
 * Számlázz.hu partner-export betöltése (2026-11-18): a beillesztett CSV-ből a
 * törzs ÜRES mezői töltődnek (adószám, székhely, számlázási/postázási cím,
 * e-mail, fizetési határidő) és a Számlázz.hu-s név névváltozat lesz. Próba
 * módban csak a tervet adja vissza. Lásd partner-szamlazz-alap.ts.
 */
export async function importSzamlazzPartnerek(csv: string, alkalmaz: boolean): Promise<{
  ok: true; szamlazzDb: number; tervek: ImportTerv[]; parositatlan: string[]; irt: number;
} | { ok: false; hiba: string }> {
  await requireEditPermission("fuvarozas");
  if (typeof csv !== "string" || csv.length < 50) return { ok: false, hiba: "Üres vagy túl rövid CSV." };
  if (csv.length > 2_000_000) return { ok: false, hiba: "Túl nagy CSV (max. 2 MB)." };
  const partnerek = await query<ImportPartner>(
    `select id::text, nev, nevvaltozatok, adoszam, szekhely, szamlazasi_cim, postazasi_cim, szamlazasi_email, fizetesi_hatarido_nap, posta_nem_kell, szamla_email_nem_kell
     from fuvar_partnerek order by nev`
  );
  const terv = szamlazzImportTerv(partnerek, csv);
  if (terv.szamlazzDb === 0) return { ok: false, hiba: "Nem Számlázz.hu partner-export: nincs „partner neve” oszlop." };
  let irt = 0;
  if (alkalmaz) {
    const session = await requireSession();
    const ki = `${session.name ?? session.username} (Számlázz.hu export)`;
    const client = await pool.connect();
    try {
      await client.query("begin");
      for (const t of terv.tervek) {
        for (const [mezo, ertek] of Object.entries(t.valtozas)) {
          // A mezőnév az ImportMezo listából jön (szamlazzTerv), nem felhasználói bemenet.
          const r = mezo === "nevvaltozatok"
            ? await client.query(`update fuvar_partnerek set nevvaltozatok = $2::text[], frissitve_at = now() where id = $1`, [t.partnerId, ertek])
            : await client.query(`update fuvar_partnerek set ${mezo} = $2, frissitve_at = now() where id = $1 and ${mezo} is null`, [t.partnerId, ertek]);
          if (r.rowCount) irt++;
          if (r.rowCount && (JAVASLAT_MEZOK as readonly string[]).includes(mezo)) {
            await client.query(
              `insert into fuvar_partner_javaslat (partner_id, mezo, ertek, forras, forras_leiras, allapot, dontes_at, dontes_by)
               values ($1, $2, $3, 'szamla', $4, 'elfogadva', now(), $5) on conflict (partner_id, mezo, ertek) do nothing`,
              [t.partnerId, mezo, String(ertek), `Számlázz.hu partner: ${t.szamlazzNev}`, ki]
            );
          }
        }
      }
      await client.query("commit");
    } catch (err) {
      await client.query("rollback").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    console.log(`[partnerek] Számlázz.hu export betöltve: ${terv.tervek.length} partner, ${irt} mező — ${ki}`);
  }
  return { ok: true, szamlazzDb: terv.szamlazzDb, tervek: terv.tervek, parositatlan: terv.parositatlan, irt };
}

/**
 * Helymaradvány törlése (2026-11-18, tulajdonos): a régi táblázatból bérfuvarok
 * fel-/lerakóhelyei (Coca-Cola, Bonduelle, FIEGE…) kerültek partnerként a
 * törzsbe. Csak az törölhető, amire semmi nem hivatkozik (megbízás a
 * töröltekkel együtt, kapcsolat, radar, pontszám) — különben hibát ad.
 */
export async function torolHivatkozatlanPartnert(id: string): Promise<{ ok: true } | { ok: false; hiba: string }> {
  await requireEditPermission("fuvarozas");
  if (!/^\d+$/.test(id)) return { ok: false, hiba: "Érvénytelen partner." };
  const [p] = await query<{ nev: string; hiv: number }>(
    `select p.nev,
       ((select count(*) from fuvar_megbizasok m where m.partner_id = p.id)
        + (select count(*) from fuvar_kapcsolatok k where k.partner_id = p.id)
        + (select count(*) from radar_kiiras r where r.partner_id = p.id))::int as hiv
     from fuvar_partnerek p where p.id = $1`,
    [id]
  );
  if (!p) return { ok: false, hiba: "Nincs ilyen partner." };
  if (p.hiv > 0) return { ok: false, hiba: `„${p.nev}” nem törölhető: ${p.hiv} megbízás/kapcsolat hivatkozik rá — előbb összevonás vagy átírás kell.` };
  const session = await requireSession();
  // A számított pontszám és a nyitott javaslatok mehetnek vele (a javaslat FK cascade).
  await query(`delete from partner_pontszam where partner_id = $1`, [id]).catch(() => {});
  await query(`delete from fuvar_partnerek where id = $1`, [id]);
  console.log(`[partnerek] törölve (hivatkozatlan): #${id} ${p.nev} — ${session.name ?? session.username}`);
  return { ok: true };
}

export async function updatePartner(id: string, mezok: Partial<Omit<Partner, "id" | "nev_kulcs" | "megbizas_db" | "utolso_megbizas" | "berfuvar" | "sajat_db" | "szallitolevel_db" | "beszallito_db" | "hivatkozas_db" | "sajatVevo" | "sajatBeszallito" | "raklapSzamla" | "kapcsolatok" | "forgalom" | "kmDij" | "rakodasFelrako" | "rakodasLerako" | "fizetesNap" | "nyitottSzamla">>): Promise<void> {
  await requireEditPermission("fuvarozas");
  const engedett = ["nev", "nevvaltozatok", "adoszam", "szekhely", "szamlazasi_cim", "postazasi_cim", "szamlazasi_email", "fizetesi_hatarido_nap",
    "papir_bekuldesi_hatarido_nap", "szamlan_kert_szam", "sablon_azonosito", "szamla_email_nem_kell", "posta_nem_kell", "megbizas_pdf_csatolva", "email_domainek", "megjegyzes"] as const;
  const set: string[] = [];
  const par: unknown[] = [id];
  for (const k of engedett) {
    if (!(k in mezok)) continue;
    par.push((mezok as Record<string, unknown>)[k]);
    set.push(`${k} = $${par.length}`);
    if (k === "nev") {
      par.push(normalizaltCegKulcs(String(mezok.nev ?? "")));
      set.push(`nev_kulcs = $${par.length}`);
    }
  }
  if (set.length === 0) return;
  set.push("frissitve_at = now()");
  await query(`update fuvar_partnerek set ${set.join(", ")} where id = $1`, par);
}

/** E5: a `forrasIds` partnereket a `celId`-be olvasztja. */
export async function osszevonPartnereket(celId: string, forrasIds: string[]): Promise<{ megbizasok: number }> {
  await requireEditPermission("fuvarozas");
  const session = await requireSession();
  const ki = session.name ?? session.username;
  const forras = forrasIds.filter((x) => x !== celId);
  if (forras.length === 0) return { megbizasok: 0 };
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows: nevek } = await client.query<{ nev: string; nevvaltozatok: string[] }>(`select nev, nevvaltozatok from fuvar_partnerek where id = any($1::bigint[])`, [forras]);
    const { rowCount } = await client.query(`update fuvar_megbizasok set partner_id = $1 where partner_id = any($2::bigint[])`, [celId, forras]);
    await client.query(`update fuvar_kapcsolatok set partner_id = $1 where partner_id = any($2::bigint[])`, [celId, forras]);
    await client.query(`update radar_kiiras set partner_id = $1 where partner_id = any($2::bigint[])`, [celId, forras]);
    await client.query(`delete from partner_pontszam where partner_id = any($1::bigint[])`, [forras]);
    const valtozatok = nevek.flatMap((n) => [n.nev, ...n.nevvaltozatok]);
    await client.query(
      `update fuvar_partnerek set nevvaltozatok = (select array_agg(distinct v) from unnest(nevvaltozatok || $2::text[]) v), frissitve_at = now() where id = $1`,
      [celId, valtozatok]
    );
    await client.query(`delete from fuvar_partnerek where id = any($1::bigint[])`, [forras]);
    await client.query(
      `insert into fuvar_megbizas_esemeny (megbizas_id, esemeny, forras, ki, reszletek)
       select m.id, 'modositva', 'ember', $2, $3 from fuvar_megbizasok m where m.partner_id = $1 and m.torolt_at is null`,
      [celId, ki, JSON.stringify({ partner_osszevonas: valtozatok })]
    );
    await client.query("commit");
    return { megbizasok: rowCount ?? 0 };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** A nyitott partner-adat javaslatok (egy partneré, vagy mindenkié). */
export async function getPartnerAdatJavaslatok(partnerId?: string): Promise<PartnerAdatJavaslat[]> {
  await requireAnyViewPermission(["fuvarozas", "elszamolas"]);
  return query<PartnerAdatJavaslat>(
    `select j.id::text, j.partner_id::text, j.mezo, j.ertek, j.forras, j.forras_leiras
     from fuvar_partner_javaslat j
     where j.allapot = 'nyitott' and ($1::bigint is null or j.partner_id = $1::bigint)
     order by j.partner_id, j.mezo, j.letrehozva_at desc`,
    [partnerId && /^\d+$/.test(partnerId) ? partnerId : null]
  ).catch(() => []);
}

/**
 * „Átveszem”: a javaslat értéke a partner-törzsbe kerül (onnan minden
 * fuvarjára érvényes), a mező többi nyitott javaslata elvetődik.
 */
export async function elfogadPartnerJavaslatot(id: string): Promise<{ ok: true } | { ok: false; hiba: string }> {
  await requireEditPermission("fuvarozas");
  const session = await requireSession();
  const ki = session.name ?? session.username;
  const [j] = await query<{ partner_id: string; mezo: JavaslatMezo; ertek: string }>(
    `select partner_id::text, mezo, ertek from fuvar_partner_javaslat where id = $1 and allapot = 'nyitott'`,
    [id]
  );
  if (!j) return { ok: false, hiba: "Ez a javaslat már nem nyitott." };
  if (!(JAVASLAT_MEZOK as readonly string[]).includes(j.mezo)) return { ok: false, hiba: "Ismeretlen mező." };
  const ertek = j.mezo.endsWith("_nap") ? Number(j.ertek) : j.ertek;
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`update fuvar_partnerek set ${j.mezo} = $2, frissitve_at = now() where id = $1`, [j.partner_id, ertek]);
    await client.query(`update fuvar_partner_javaslat set allapot = 'elfogadva', dontes_at = now(), dontes_by = $2 where id = $1`, [id, ki]);
    await client.query(
      `update fuvar_partner_javaslat set allapot = 'elvetve', dontes_at = now(), dontes_by = $3
       where partner_id = $1 and mezo = $2 and allapot = 'nyitott'`,
      [j.partner_id, j.mezo, ki]
    );
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { ok: true };
}

/** „Elvetem”: a javaslat nem jön elő újra (ugyanez az érték ugyanerre a mezőre). */
export async function elvetPartnerJavaslatot(id: string): Promise<{ ok: true } | { ok: false; hiba: string }> {
  await requireEditPermission("fuvarozas");
  const session = await requireSession();
  await query(
    `update fuvar_partner_javaslat set allapot = 'elvetve', dontes_at = now(), dontes_by = $2 where id = $1 and allapot = 'nyitott'`,
    [id, session.name ?? session.username]
  );
  return { ok: true };
}

/** Új partner postázási címe közvetlenül a fuvar részleteiből (a partner-törzsbe ír). */
export async function setPartnerPostazasiCim(partnerId: string, cim: string): Promise<{ ok: true } | { ok: false; hiba: string }> {
  await requireEditPermission("fuvarozas");
  const c = typeof cim === "string" ? cim.trim().replace(/\s+/g, " ") : "";
  if (c.length < 5 || c.length > 200) return { ok: false, hiba: "Adj meg egy teljes címet (irányítószám, település, utca, házszám)." };
  if (!/^\d+$/.test(partnerId)) return { ok: false, hiba: "Érvénytelen partner." };
  await query(`update fuvar_partnerek set postazasi_cim = $2, frissitve_at = now() where id = $1`, [partnerId, c]);
  await query(
    `update fuvar_partner_javaslat set allapot = 'elvetve', dontes_at = now() where partner_id = $1 and mezo = 'postazasi_cim' and allapot = 'nyitott'`,
    [partnerId]
  );
  return { ok: true };
}

/** „Hiányzók kitöltése”: a partner-törzs üres mezői a számláinkból és az egyértelmű megbízás-adatokból (lib/fuvarozas2/partner-kitoltes.ts). */
export async function kitoltHianyzoPartnerAdatokat(): Promise<{ partner: number; mezo: number }> {
  await requireEditPermission("fuvarozas");
  const session = await requireSession();
  // A még ki nem olvasott megbízás-iratok (PDF, Word) a háttérben futnak: az
  // ingyenes modell iratonként akár 1–3 perc (2026-11-17), a gomb ne várjon rá.
  // Az új javaslatok a következő megnyitáskor látszanak.
  void futtatPartnerJavaslatokat(2).catch((err) => console.error("[partner-javaslat] kézi kör:", err));
  const r = await futtatPartnerKitoltest(`${session.name ?? session.username} (automatikus kitöltés)`);
  return { partner: r.partner, mezo: r.mezo };
}

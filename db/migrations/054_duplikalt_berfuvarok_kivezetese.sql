-- Duplikált bér fuvarok kivezetése (2026-11-29, Budaházi Zoltán döntése).
--
-- MIÉRT: 2026 szeptemberében egy újraimport hét bér fuvart másodszor is
-- felvett (#145–#152). A párok azonos pozíciószámmal, számlaszámmal és
-- díjjal élnek, ezért a Kimutatás és az Eredmény (soronként összegzett
-- fuvardíj) kb. 1 115 000 Ft-tal több bevételt mutat. A számlázást nem
-- érinti: mindegyik fuvar egyszer lett kiszámlázva. A felület a számlázott
-- fuvar törlését tiltja (torolMegbizast), ezért migrációs lépés.
-- A tulajdonos döntése: a magasabb sorszámú tag a felesleges.
--
-- MIT: párosonként (marad → kivezetve) csak akkor, ha a kivezetendő sor még
-- él, és számlaszáma, díja, pénzneme és pozíciószáma azonos a megmaradóéval.
-- Ha valamelyik feltétel nem teljesül, a pár kimarad (nem hiba).
--   1. a kivezetett sor iratait (fuvar_dokumentumok) a megmaradó kapja, ha
--      ott még nincs azonos kliens_kulcs — a fuvarlevél-fotók így nem vesznek el;
--   2. a hozzá párosított szállítólevél újra szabad (ugyanúgy, mint a
--      torolMegbizast-ban): a 15 percenkénti párosítás a megmaradó sorra teheti;
--   3. soft-delete (lib/megbizasok/torles.ts torlesSet), fizikai törlés nincs;
--   4. eseménynapló mindkét soron.
--
-- VISSZAÁLLÍTÁS: a fuvar részletéből a „Visszaállítás” (visszaallitTorolt),
-- vagy egy új migrációval. A fuvar_elszamolas, a megállók és a menetek
-- érintetlenek; a törölt sort a riportok a torolt_at alapján kihagyják.
--
-- A tranzakciót a scripts/migrate.mjs nyitja — itt nincs begin/commit.

do $$
declare
  p record;
  marad_sor fuvar_megbizasok%rowtype;
  ki_sor fuvar_megbizasok%rowtype;
  athelyezett int;
  felszabadult int;
begin
  for p in
    select * from (values (81, 145), (82, 146), (84, 147), (86, 149), (93, 150), (120, 151), (133, 152)) as v(marad, kivezet)
  loop
    select * into marad_sor from fuvar_megbizasok where id = p.marad and torolt_at is null;
    select * into ki_sor from fuvar_megbizasok where id = p.kivezet and torolt_at is null;

    if marad_sor.id is null or ki_sor.id is null
       or coalesce(marad_sor.szamla_szam, '') = ''
       or marad_sor.szamla_szam is distinct from ki_sor.szamla_szam
       or marad_sor.fuvardij is distinct from ki_sor.fuvardij
       or marad_sor.fuvardij_penznem is distinct from ki_sor.fuvardij_penznem
       or coalesce(marad_sor.pozicioszam, '') is distinct from coalesce(ki_sor.pozicioszam, '')
    then
      continue;
    end if;

    update fuvar_dokumentumok d set fuvar_id = p.marad
     where d.fuvar_id = p.kivezet
       and (d.kliens_kulcs is null or not exists (
             select 1 from fuvar_dokumentumok m where m.fuvar_id = p.marad and m.kliens_kulcs = d.kliens_kulcs));
    get diagnostics athelyezett = row_count;

    update szallitolevel_import set megbizas_id = null, parositas_allapot = 'nyitott'
     where megbizas_id = p.kivezet and parositas_allapot = 'parositva';
    get diagnostics felszabadult = row_count;

    update fuvar_megbizasok
       set statusz = 'torolt', torolt_at = coalesce(torolt_at, now()), torolt_by = 'migráció 054 (duplikátum)'
     where id = p.kivezet;

    insert into fuvar_megbizas_esemeny (megbizas_id, esemeny, forras, ki, reszletek)
    values
      (p.kivezet, 'torolve', 'migracio', 'migráció 054',
       jsonb_build_object('ok', 'duplikátum', 'megmarado', p.marad, 'iratok_athelyezve', athelyezett, 'szallitolevel_felszabadult', felszabadult)),
      (p.marad, 'migracio', 'migracio', 'migráció 054',
       jsonb_build_object('duplikatum_kivezetve', p.kivezet, 'iratok_athelyezve', athelyezett));
  end loop;
end $$;

-- A #478 lerakójának téves GPS-érintése (2026-12-11, Budaházi Zoltán döntése).
--
-- MIÉRT: a #478 (Nyíregyháza → Balkány, saját fuvar, AOPU-427) Balkány-
-- lerakója megkapta a #483 balkányi érkezését (12-11 08:49), pedig a #478-at
-- még fel sem rakták. A párosítás hibáját a cd966b2 commit javította
-- (lib/fuvarozas/idovonal.ts felrakoNelkulLerakhat), de a megálló-napló
-- (gpsErintesTx) csak felír, nem töröl, ezért a már tárolt téves érték
-- magától nem tűnik el.
--
-- MIT: csak a #478 lerakójának gps_erkezes/gps_tavozas mezője nullázódik, és
-- csak akkor, ha a felrakója még semmilyen módon nincs igazolva (se GPS, se
-- kézi „Felrakva”) és az érkezés 12-11-i — ha közben valóban felrakták,
-- a lépés nem csinál semmit. Az állapotot (allapot) nem érinti; a trigger
-- csak üres → kitöltött váltásra lép.
--
-- A tranzakciót a scripts/migrate.mjs nyitja — itt nincs begin/commit.

update fuvar_megallok g
   set gps_erkezes = null, gps_tavozas = null
 where g.megbizas_id = 478
   and g.tipus = 'lerako'
   and g.gps_erkezes is not null
   and (g.gps_erkezes at time zone 'Europe/Budapest')::date = date '2026-12-11'
   and not exists (
     select 1 from fuvar_megallok f
      where f.megbizas_id = 478 and f.tipus = 'felrako'
        and (f.gps_erkezes is not null or f.sofor_kesz_at is not null)
   );

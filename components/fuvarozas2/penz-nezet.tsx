import Link from "next/link";
import { cn } from "@/lib/utils";
import { SzamlazasiSegedGomb } from "@/components/fuvarozas2/szamlazasi-seged";
import { PapirGomb } from "@/components/fuvarozas2/papir-gomb";
import { munkaasztalLink, type MunkaasztalSzuro } from "@/components/fuvarozas2/munkaasztal";
import { osszegSzoveg, PENZ_SZUROK, type Osszegek, type PenzSzuro } from "@/lib/fuvarozas2/penz-lista-alap";
import { eFt } from "@/lib/fuvarozas2/kocsi-sinek-alap";
import type { PenzLista, PenzSor } from "@/lib/fuvarozas2/penz-lista";

// Megbízások · pénz-szűrők (a darabszám mellett az összeg is, 2026-12-07: a
// külön összesítő sor megszűnt) és a postázott / lezárt találatok táblája.

const datum = (iso: string | null) => (iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}.` : "—");

/** Rövid összeg a szűrő-pirulára: forint „845 e Ft” / „10,0 M Ft”, deviza egészre kerekítve; a pontos összeg az egér alatt. */
function rovidOsszeg(o: Osszegek): string {
  const r = Object.entries(o).filter(([, v]) => Math.round(v) !== 0).sort(([x], [y]) => (x === "Ft" ? 1 : y === "Ft" ? -1 : x.localeCompare(y)));
  return r.map(([k, v]) => (k === "Ft" ? eFt(v) : `${Math.round(v).toLocaleString("hu-HU")} ${k}`)).join(" + ");
}

/**
 * A pénz-szűrők szegmentált sávja (eszközsor). Szűrő nélkül minden nyitott
 * megbízás látszik; szűrővel az oszlopok csak a találatokat mutatják, a
 * postázott / lezárt találatok pedig alul, a PenzTabla-ban.
 */
export function PenzSzuroSav({ adat, szuro }: { adat: PenzLista; szuro: MunkaasztalSzuro }) {
  const o = adat.ossz;
  const penz = szuro.penz as PenzSzuro | undefined;
  const link = (v: Partial<MunkaasztalSzuro>) => munkaasztalLink(szuro, { reszlet: undefined, elvinni: undefined, ...v });
  const pirula = (aktiv: boolean) =>
    cn("whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-medium", aktiv ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground");
  const kor = o.kintlevo.savok.map(osszegSzoveg);
  // A korábbi összesítő sor adatai a pirulákon: darab · rövid összeg (a pontos összeg és a részlet az egér alatt).
  const extra: Partial<Record<PenzSzuro, { osszeg?: Osszegek; cim: string; szin?: string }>> = {
    szamlazatlan: { osszeg: o.szamlazatlan.osszeg, cim: `Számlázatlan (nettó): ${osszegSzoveg(o.szamlazatlan.osszeg)}`, szin: o.szamlazatlan.db ? "text-warning" : undefined },
    papir: { cim: o.papir.db ? `A legrégebbi ${o.papir.legregebbi} napos` : "Minden papír megvan", szin: o.papir.db ? "text-warning" : undefined },
    kikuldve: { osszeg: o.kintlevo.osszeg, cim: `Kintlévőség (nettó): ${osszegSzoveg(o.kintlevo.osszeg)} · 0–30 nap: ${kor[0]} · 31–60: ${kor[1]} · 60+: ${kor[2]}` },
    lejart: { osszeg: o.lejart.osszeg, cim: `Lejárt (nettó): ${osszegSzoveg(o.lejart.osszeg)} · ${o.lejart.db} számla`, szin: o.lejart.db ? "text-destructive" : undefined },
    fizetve: { osszeg: o.befolyt.osszeg, cim: `Befolyt ebben a hónapban (nettó): ${osszegSzoveg(o.befolyt.osszeg)} · ${o.befolyt.db} számla`, szin: "text-success" },
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex flex-wrap items-center gap-0.5 rounded-full bg-black/[0.06] p-0.5">
        <Link href={link({ penz: undefined })} scroll={false} className={pirula(!penz)}>
          Minden nyitott
        </Link>
        {PENZ_SZUROK.map((f) => {
          const x = extra[f.k];
          const db = f.k !== "mind" && f.k !== "fizetve" && o.szamok[f.k] ? o.szamok[f.k] : 0;
          const osszeg = x?.osszeg ? rovidOsszeg(x.osszeg) : "";
          return (
            <Link key={f.k} href={link({ penz: f.k })} scroll={false} className={pirula(penz === f.k)} title={x?.cim}>
              {f.c}{db ? <> · <b className={cn("font-semibold", x?.szin)}>{db}</b></> : null}
              {osszeg ? <span className={cn("ml-1 text-[11px] tabular-nums", x?.szin ?? "text-muted-foreground")}>{osszeg}</span> : null}
            </Link>
          );
        })}
      </div>
      {penz ? (
        <Link href={link({ sajatIs: !szuro.sajatIs })} scroll={false} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <span className={cn("inline-block size-4 rounded border", szuro.sajatIs && "border-foreground bg-foreground")} aria-hidden />
          Saját áru is (nincs számlája)
        </Link>
      ) : null}
    </div>
  );
}

/** A pénz-szűrő postázott / lezárt találatai (amelyek már egyik nyitott oszlopban sincsenek). */
export function PenzTabla({ sorok, osszes, szuro, elszamolasJog }: { sorok: PenzSor[]; osszes: number; szuro: MunkaasztalSzuro; elszamolasJog: boolean }) {
  return (
    <section className="overflow-x-auto rounded-2xl bg-card ring-1 ring-foreground/10" aria-label="Postázott és lezárt találatok">
      <h2 className="px-4 pt-3 text-sm font-semibold">Postázott / lezárt <span className="text-xs font-normal text-muted-foreground">{osszes}</span></h2>
      <table className="w-full min-w-[1100px] text-sm [&_td]:whitespace-nowrap">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Nap</th><th className="px-2 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">Megbízó</th><th className="px-2 py-2 font-medium">Reláció</th>
            <th className="px-2 py-2 text-right font-medium">km</th><th className="px-2 py-2 text-right font-medium">Ár</th><th className="px-2 py-2 text-right font-medium">Ft/km</th>
            <th className="px-2 py-2 font-medium">Papír (CMR)</th><th className="px-2 py-2 font-medium">Számla</th><th className="px-2 py-2 font-medium">Esedékes</th><th className="px-2 py-2 font-medium">Fizetve</th><th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {sorok.map((s) => <Sor key={s.id} s={s} reszlet={munkaasztalLink(szuro, { reszlet: s.id })} elszamolasJog={elszamolasJog} />)}
        </tbody>
      </table>
      {osszes > sorok.length ? <p className="border-t px-4 py-2 text-xs text-muted-foreground">Az első {sorok.length} látszik a(z) {osszes}-ból — a keresővel szűkíthetsz.</p> : null}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">A számla fizetettsége a Számlázz.hu-ból jön.</p>
    </section>
  );
}

function Sor({ s, reszlet, elszamolasJog }: { s: PenzSor; reszlet: string; elszamolasJog: boolean }) {
  const a = s.a;
  const sz = s.szamla;
  return (
    <tr className="border-t border-foreground/5">
      <td className="px-4 py-2 tabular-nums">{datum(s.nap)}</td>
      <td className="px-2 py-2 tabular-nums"><Link href={reszlet} scroll={false} className="underline-offset-2 hover:underline">{s.id}</Link></td>
      <td className="px-2 py-2"><Link href={reszlet} scroll={false} className="font-medium hover:underline">{s.megbizo}</Link>{s.jelleg === "sajat" ? <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-[11px] text-primary">saját</span> : null}</td>
      <td className="max-w-[16rem] truncate px-2 py-2">{s.relacio}</td>
      <td className="px-2 py-2 text-right tabular-nums">{s.km ?? "—"}</td>
      <td className="px-2 py-2 text-right tabular-nums">{s.jelleg === "ber" && s.fuvardij ? `${Math.round(s.fuvardij).toLocaleString("hu-HU")} ${s.penznem === "HUF" ? "Ft" : s.penznem}` : "—"}</td>
      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{s.ftKm ?? "—"}</td>
      <td className={cn("px-2 py-2", a.papirHianyzik && "font-medium text-[var(--f2-amb)]")}>
        <span className="flex items-center gap-2">
          <span>
            {s.vanPapir ? "megvan" : a.papirHianyzik ? `hiányzik · ${a.kor} napja` : "—"}
            {!s.vanPapir && s.fotoVan && s.jelleg === "ber" ? <span className="ml-1 text-xs font-normal text-muted-foreground">· fotó van</span> : null}
            {a.szamlazvaPapirNelkul ? <span className="ml-1.5 rounded-full bg-[var(--f2-amb-l)] px-1.5 text-[11px]" title="A számla kiment, de az eredeti papír még nincs nálunk — ne vesszen el">számlázva, papír még nincs</span> : null}
          </span>
          {elszamolasJog && s.jelleg === "ber" && (s.vanPapir || a.papirHianyzik) ? <PapirGomb megbizasId={s.id} megvan={s.vanPapir} /> : null}
        </span>
      </td>
      <td className={cn("px-2 py-2", a.szamlazatlan && "font-medium text-[var(--f2-amb)]")}>
        {s.jelleg === "sajat" ? <span className="text-muted-foreground">nem kell</span> : s.szamlaSzam ? <span className="font-mono text-xs">{s.szamlaSzam}</span> : `számlázható · ${a.kor} napja`}
      </td>
      <td className={cn("px-2 py-2 tabular-nums", a.lejart && "font-medium text-[var(--f2-red)]")}>{sz?.hatarido ? datum(sz.hatarido) : "—"}{a.lejart ? ` · lejárt ${a.lejartNap} napja` : ""}</td>
      <td className="px-2 py-2 tabular-nums">{sz?.fizetve ? <span className="text-[var(--f2-mint)]">{datum(sz.fizetveNap)}</span> : s.szamlaSzam && !sz ? <span className="text-xs text-muted-foreground">nincs a Számlázz.hu-ban</span> : "—"}</td>
      <td className="px-4 py-1.5 text-right">
        {a.szamlazatlan ? <SzamlazasiSegedGomb megbizasId={s.id} elszamolasJog={elszamolasJog} />
          : a.papirHianyzik && !s.fotoVan ? <Link href={reszlet} scroll={false} className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted">Fotó feltöltése</Link>
          : null}
      </td>
    </tr>
  );
}

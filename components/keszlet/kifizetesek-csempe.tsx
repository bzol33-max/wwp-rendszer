"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getKifizetesek30Nap, type Kifizetes } from "@/lib/keszlet/actions";

function ft(n: number) {
  return `${n.toLocaleString("hu-HU")} Ft`;
}

function szovegesElszamolas(k: Kifizetes) {
  const sorok = k.tetelek.map(
    (t) => `${t.leadva}  ${t.type}  ${t.qty} db × ${ft(t.unit_price)} = ${ft(t.total)}`
  );
  return [
    `Elszámolás — ${k.seller}`,
    `Kifizetve: ${k.paidAt}`,
    "",
    ...sorok,
    "",
    `Összesen: ${k.qty} db · ${ft(k.total)}`,
  ].join("\n");
}

// Kis „Kifizetések” gomb a Kifizetésre váró tételek csempe fejlécében.
// Megnyomásra felugró ablakban az utolsó 30 nap kifizetései (eladónként,
// kifizetésenként); a sor melletti kis gombbal a tételes lista nyílik.
export function KifizetesekGomb() {
  const [nyitva, setNyitva] = useState(false);
  const [lista, setLista] = useState<Kifizetes[] | null>(null);
  const [tetel, setTetel] = useState<Kifizetes | null>(null);

  useEffect(() => {
    if (!nyitva) return;
    let el = false;
    getKifizetesek30Nap()
      .then((r) => {
        if (!el) setLista(r);
      })
      .catch(() => {
        if (!el) setLista([]);
      });
    return () => {
      el = true;
    };
  }, [nyitva]);

  async function masol(k: Kifizetes) {
    try {
      await navigator.clipboard.writeText(szovegesElszamolas(k));
      toast.success("Elszámolás a vágólapon.");
    } catch {
      toast.error("Nem sikerült másolni.");
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setLista(null);
          setNyitva(true);
        }}
      >
        Kifizetések
      </Button>

      <Dialog open={nyitva} onOpenChange={setNyitva}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Kifizetések — utolsó 30 nap</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-1 overflow-y-auto">
            {lista === null && <p className="text-sm text-[#6E6E73]">Betöltés…</p>}
            {lista?.length === 0 && <p className="text-sm text-[#6E6E73]">Nincs kifizetés az utolsó 30 napban.</p>}
            {lista?.map((k) => (
              <div
                key={k.key}
                className="flex items-center justify-between gap-2 rounded-md bg-[#EEF3FB] px-2.5 py-1.5 text-sm"
              >
                <span className="min-w-0 truncate text-[#6E6E73]">
                  {k.paidAt} · <span className="font-medium text-[#1D1D1F]">{k.seller}</span> · {k.qty} db
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-medium tabular-nums">{ft(k.total)}</span>
                  <button
                    type="button"
                    onClick={() => setTetel(k)}
                    title="Tételes lista"
                    className="rounded-md border bg-white p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={tetel !== null} onOpenChange={(o) => !o && setTetel(null)}>
        <DialogContent className="sm:max-w-2xl">
          {tetel && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {tetel.seller} — kifizetve {tetel.paidAt}
                </DialogTitle>
              </DialogHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Leadva</TableHead>
                    <TableHead>Típus</TableHead>
                    <TableHead className="text-right">DB</TableHead>
                    <TableHead className="text-right">Egységár</TableHead>
                    <TableHead className="text-right">Összeg</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tetel.tetelek.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="tabular-nums">{t.leadva}</TableCell>
                      <TableCell>{t.type}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.qty}</TableCell>
                      <TableCell className="text-right tabular-nums">{ft(t.unit_price)}</TableCell>
                      <TableCell className="text-right tabular-nums">{ft(t.total)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell colSpan={2} className="font-semibold">
                      Összesen
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{tetel.qty}</TableCell>
                    <TableCell />
                    <TableCell className="text-right font-semibold tabular-nums">{ft(tetel.total)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => masol(tetel)}>
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                  Másolás
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Copy } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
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

// Az utolsó 30 nap kifizetései (a „Kifizetés” gombbal kiegyenlített tételek),
// eladónként és kifizetésenként. A sor melletti kis gomb nyitja a tételes listát.
// reloadToken: a szülő minden újratöltéskor növeli, így egy friss kifizetés azonnal látszik.
export function KifizetesekCsempe({ reloadToken }: { reloadToken: number }) {
  const [lista, setLista] = useState<Kifizetes[] | null>(null);
  const [nyitott, setNyitott] = useState<Kifizetes | null>(null);

  useEffect(() => {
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
  }, [reloadToken]);

  async function masol(k: Kifizetes) {
    try {
      await navigator.clipboard.writeText(szovegesElszamolas(k));
      toast.success("Elszámolás a vágólapon.");
    } catch {
      toast.error("Nem sikerült másolni.");
    }
  }

  return (
    <Card className="shrink-0 gap-2 py-3">
      <div className="flex items-center justify-between px-4">
        <h3 className="text-sm font-semibold text-[#1D1D1F]">Kifizetések</h3>
        <span className="text-xs text-[#6E6E73]">utolsó 30 nap</span>
      </div>
      <div className="max-h-44 space-y-1 overflow-y-auto px-4">
        {lista === null && <p className="text-xs text-[#6E6E73]">Betöltés…</p>}
        {lista?.length === 0 && <p className="text-xs text-[#6E6E73]">Nincs kifizetés az utolsó 30 napban.</p>}
        {lista?.map((k) => (
          <div
            key={k.key}
            className="flex items-center justify-between gap-2 rounded-md bg-[#EEF3FB] px-2.5 py-1.5 text-xs"
          >
            <span className="min-w-0 truncate text-[#6E6E73]">
              {k.paidAt} · <span className="font-medium text-[#1D1D1F]">{k.seller}</span> · {k.qty} db
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-medium tabular-nums">{ft(k.total)}</span>
              <button
                type="button"
                onClick={() => setNyitott(k)}
                title="Tételes lista"
                className="rounded-md border bg-white p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ClipboardList className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={nyitott !== null} onOpenChange={(o) => !o && setNyitott(null)}>
        <DialogContent className="sm:max-w-2xl">
          {nyitott && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {nyitott.seller} — kifizetve {nyitott.paidAt}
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
                  {nyitott.tetelek.map((t) => (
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
                    <TableCell className="text-right font-semibold tabular-nums">{nyitott.qty}</TableCell>
                    <TableCell />
                    <TableCell className="text-right font-semibold tabular-nums">{ft(nyitott.total)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => masol(nyitott)}>
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                  Másolás
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { KpiTile, FraudBadge } from '../components/ui-bits';
import { fmt, num, shortId, formatTime } from '../lib/format';
import { useLiveStream } from '../lib/live-stream';
import type { ProcessedHistoryRow } from '../lib/types';

const TYPES = ['TRANSFER', 'CASH_OUT', 'CASH_IN', 'PAYMENT', 'DEBIT'];
const PAGE_SIZE = 25;

export default function HistoryPage() {
  // Durable processed counters from the always-on streaming engine — tick up live as rows are saved.
  const { stats } = useLiveStream();
  const [klass, setKlass] = useState('all');
  const [txnType, setTxnType] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(0);

  const [rows, setRows] = useState<ProcessedHistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Debounce the free-text search so we query on a pause, not every keystroke.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 400);
    return () => clearTimeout(id);
  }, [query]);

  // Reset to the first page whenever a filter changes.
  useEffect(() => {
    setPage(0);
  }, [klass, txnType, debouncedQuery]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(false);
    const params = new URLSearchParams({
      klass,
      type: txnType,
      q: debouncedQuery,
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    });
    void fetch(`/api/processed/history?${params.toString()}`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error('load failed');
        return r.json();
      })
      .then((body: { rows: ProcessedHistoryRow[]; total: number }) => {
        setRows(body.rows ?? []);
        setTotal(body.total ?? 0);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(true);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [klass, txnType, debouncedQuery, page]);

  // Quietly pull the newest rows as the live counter advances, when viewing the unfiltered first page.
  useEffect(() => {
    if (page !== 0 || klass !== 'all' || txnType || debouncedQuery) return;
    let active = true;
    const params = new URLSearchParams({ klass: 'all', type: '', q: '', limit: String(PAGE_SIZE), offset: '0' });
    void fetch(`/api/processed/history?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { rows: ProcessedHistoryRow[]; total: number } | null) => {
        if (active && body) {
          setRows(body.rows ?? []);
          setTotal(body.total ?? 0);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // Re-run only when the live processed count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.streamed]);

  const flagRate = stats.streamed > 0 ? stats.flagged / stats.streamed : null;

  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  const canPrev = page > 0;
  const canNext = (page + 1) * PAGE_SIZE < total;

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">Processed history</h1>
        <p className="text-sm text-muted-foreground">
          Every scored transaction saved to the console, newest first · stored in Lakebase
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile label="Processed" value={fmt.int(stats.streamed)} sub="Saved to Lakebase" live />
        <KpiTile label="Flagged by model" value={fmt.int(stats.flagged)} tone="fraud" sub="Predicted fraud" live />
        <KpiTile label="Fraud caught" value={fmt.int(stats.fraudCaught)} tone="warning" sub="Flagged & truly fraud" live />
        <KpiTile label="Flag rate" value={flagRate == null ? '—' : fmt.percent(flagRate)} tone="success" sub="Share flagged" live />
      </div>

      <Card className="min-w-0">
        <CardHeader className="flex-row flex-wrap items-end justify-between gap-4 space-y-0">
          <div>
            <CardTitle>Saved transactions</CardTitle>
            <CardDescription>
              {loading ? 'Loading…' : total === 0 ? 'No matching transactions' : `${fmt.int(total)} transactions match`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="h-search">Search</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="h-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Transaction or account"
                  className="w-[220px] pl-8"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-class">Class</Label>
              <Select value={klass} onValueChange={setKlass}>
                <SelectTrigger id="h-class" className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="flagged">Flagged</SelectItem>
                  <SelectItem value="pass">Pass</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-type">Type</Label>
              <Select value={txnType || 'all'} onValueChange={(v) => setTxnType(v === 'all' ? '' : v)}>
                <SelectTrigger id="h-type" className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  {TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="py-12 text-center text-sm text-destructive">Couldn't load the processed history.</p>
          ) : loading ? (
            <Skeleton className="h-[420px] w-full" />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No processed transactions match these filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Transaction</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Model score</TableHead>
                    <TableHead>Prediction</TableHead>
                    <TableHead>Actual</TableHead>
                    <TableHead>Processed</TableHead>
                    <TableHead>By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const flagged = r.predicted_fraud === 1;
                    return (
                      <TableRow key={r.transaction_id}>
                        <TableCell className="font-mono text-xs">{shortId(r.transaction_id)}</TableCell>
                        <TableCell className="text-sm">{r.transaction_type ?? '—'}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">{fmt.currencyExact(r.amount)}</TableCell>
                        <TableCell
                          className={`text-right text-sm tabular-nums ${
                            flagged ? 'font-semibold text-destructive' : 'text-muted-foreground'
                          }`}
                        >
                          {fmt.percent(num(r.fraud_score))}
                        </TableCell>
                        <TableCell>
                          {flagged ? (
                            <Badge className="bg-destructive text-destructive-foreground hover:bg-destructive">
                              Flagged
                            </Badge>
                          ) : (
                            <Badge variant="outline">Pass</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <FraudBadge isFraud={r.is_fraud ?? 0} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatTime(r.first_processed_at)}
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-xs text-muted-foreground" title={r.processed_by ?? ''}>
                          {r.processed_by ?? '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {!loading && !error && total > 0 ? (
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Showing {fmt.int(from)}–{fmt.int(to)} of {fmt.int(total)}
              </p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={!canPrev}>
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  Previous
                </Button>
                <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={!canNext}>
                  Next
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

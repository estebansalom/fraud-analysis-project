import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useAnalyticsQuery,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  Textarea,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { ShieldAlert, ShieldCheck, HelpCircle, Inbox, Trash2 } from 'lucide-react';
import { KpiTile, RiskBadge, FraudBadge, VerdictBadge } from '../components/ui-bits';
import { fmt, num, shortId } from '../lib/format';
import type { SuspiciousTxn, Review, Verdict, QueueItem } from '../lib/types';
import { useDatasetParams } from '../lib/dataset';

const RISK_LEVELS = ['CRITICAL', 'HIGH'];
const TYPES = ['TRANSFER', 'CASH_OUT', 'CASH_IN', 'PAYMENT', 'DEBIT'];

export default function ReviewPage() {
  const [risk, setRisk] = useState('');
  const [txnType, setTxnType] = useState('');
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [analyst, setAnalyst] = useState('');
  const [active, setActive] = useState<SuspiciousTxn | null>(null);

  useEffect(() => {
    void fetch('/api/whoami')
      .then((r) => r.json())
      .then((b: { email: string }) => setAnalyst(b.email))
      .catch(() => undefined);
  }, []);

  const loadReviews = useCallback(() => {
    void fetch('/api/reviews')
      .then((r) => r.json())
      .then((list: Review[]) => {
        const map: Record<string, Review> = {};
        for (const r of list) map[r.transaction_id] = r;
        setReviews(map);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadReviews();
    // Poll so verdicts saved elsewhere (or in another tab) surface without a reload.
    const id = setInterval(loadReviews, 5000);
    return () => clearInterval(id);
  }, [loadReviews]);

  const [routed, setRouted] = useState<SuspiciousTxn[]>([]);
  // Ids dismissed this session — filtered out of poll results so a request already in flight when
  // the trashcan is clicked can't momentarily re-add a just-removed row.
  const dismissedRef = useRef<Set<string>>(new Set());
  const loadRouted = useCallback(() => {
    void fetch('/api/queue')
      .then((r) => r.json())
      .then((list: QueueItem[]) => {
        setRouted(
          list
            .filter((q) => !dismissedRef.current.has(q.transaction_id))
            .map((q) => ({
            transaction_id: q.transaction_id,
            risk_level: q.risk_level ?? (num(q.fraud_score) >= 0.8 ? 'CRITICAL' : 'HIGH'),
            risk_score: Math.round(num(q.fraud_score) * 100),
            transaction_type: q.transaction_type ?? '—',
            amount: q.amount ?? 0,
            orig_account_id: q.orig_account_id ?? '',
            dest_account_id: q.dest_account_id ?? '',
            rules: '',
            dest_fraud_txn_count: 0,
            dest_has_fraud_history: false,
            is_fraud: q.is_fraud ?? 0,
            is_flagged_fraud: 0,
            source: 'live' as const,
            fraud_score: q.fraud_score ?? 0,
            routed_by: q.routed_by,
            routed_at: q.routed_at,
          })),
        );
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadRouted();
    // Poll the review queue so transactions sent from the live feed appear here
    // within a few seconds, without needing to navigate away and back.
    const id = setInterval(loadRouted, 5000);
    return () => clearInterval(id);
  }, [loadRouted]);

  const removeRouted = useCallback(async (id: string) => {
    dismissedRef.current.add(id);
    setRouted((prev) => prev.filter((r) => r.transaction_id !== id));
    const res = await fetch(`/api/queue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    // If the delete didn't take, allow it back on the next poll.
    if (!(res.ok || res.status === 204)) dismissedRef.current.delete(id);
  }, []);

  const dataset = useDatasetParams();
  const params = useMemo(
    () => ({ ...dataset, risk: sql.string(risk), txn_type: sql.string(txnType) }),
    [dataset, risk, txnType],
  );
  const { data, loading, error } = useAnalyticsQuery('investigation_queue', params);
  const rows = Array.isArray(data) ? (data as SuspiciousTxn[]) : [];

  const counts = useMemo(() => {
    const c = { confirmed_fraud: 0, false_positive: 0, needs_more_info: 0 };
    let preventedAmount = 0;
    let clearedAmount = 0;
    for (const r of Object.values(reviews)) {
      c[r.verdict] += 1;
      if (r.verdict === 'confirmed_fraud') preventedAmount += num(r.amount);
      if (r.verdict === 'false_positive') clearedAmount += num(r.amount);
    }
    return { ...c, preventedAmount, clearedAmount };
  }, [reviews]);

  const reviewedInQueue = rows.filter((r) => reviews[r.transaction_id]).length;

  const saveVerdict = useCallback(
    async (txn: SuspiciousTxn, verdict: Verdict, notes: string) => {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_id: txn.transaction_id,
          verdict,
          risk_level: txn.risk_level,
          amount: num(txn.amount),
          notes: notes || undefined,
        }),
      });
      if (res.ok) {
        const saved = (await res.json()) as Review;
        setReviews((prev) => ({ ...prev, [txn.transaction_id]: saved }));
      }
    },
    [],
  );

  const clearVerdict = useCallback(async (id: string) => {
    const res = await fetch(`/api/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok || res.status === 204) {
      setReviews((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }, []);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">Manual review</h1>
          <p className="text-sm text-muted-foreground">
            Investigation queue of HIGH / CRITICAL transactions flagged by the rule engine
          </p>
        </div>
        {analyst ? (
          <Badge variant="outline" className="text-xs">
            Reviewing as {analyst}
          </Badge>
        ) : null}
      </header>

      <Card className="min-w-0 border-success/40 bg-success/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-success/15 text-success">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Fraud losses prevented
              </p>
              <p className="text-3xl font-semibold tabular-nums text-success">
                {fmt.currency(counts.preventedAmount)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {fmt.int(counts.confirmed_fraud)} transaction{counts.confirmed_fraud === 1 ? '' : 's'} confirmed as
                fraud · {fmt.currencyExact(counts.preventedAmount)}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Cleared as valid</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">{fmt.currency(counts.clearedAmount)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {fmt.int(counts.false_positive)} false positive{counts.false_positive === 1 ? '' : 's'}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile label="Reviewed in queue" value={`${reviewedInQueue} / ${rows.length}`} loading={loading} />
        <KpiTile label="Confirmed fraud" value={fmt.int(counts.confirmed_fraud)} tone="fraud" />
        <KpiTile label="False positives" value={fmt.int(counts.false_positive)} tone="success" />
        <KpiTile label="Needs more info" value={fmt.int(counts.needs_more_info)} tone="warning" />
      </div>

      {routed.length > 0 ? (
        <Card className="min-w-0 border-primary/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-primary" />
              Routed from live feed
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                {routed.length}
              </span>
            </CardTitle>
            <CardDescription>
              Model-flagged transactions analysts sent over from real-time scoring — review or dismiss each
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="max-h-[360px] overflow-x-auto overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Transaction</TableHead>
                    <TableHead>Risk</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Model score</TableHead>
                    <TableHead>Routed by</TableHead>
                    <TableHead>Verdict</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {routed.map((r) => {
                    const review = reviews[r.transaction_id];
                    return (
                      <TableRow key={r.transaction_id}>
                        <TableCell className="font-mono text-xs">{shortId(r.transaction_id)}</TableCell>
                        <TableCell>
                          <RiskBadge level={r.risk_level} />
                        </TableCell>
                        <TableCell className="text-sm">{r.transaction_type}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {fmt.currencyExact(r.amount)}
                        </TableCell>
                        <TableCell className="text-right text-sm font-semibold tabular-nums text-destructive">
                          {fmt.percent(r.fraud_score)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{r.routed_by}</TableCell>
                        <TableCell>
                          {review ? (
                            <VerdictBadge verdict={review.verdict} />
                          ) : (
                            <span className="text-xs text-muted-foreground">Unreviewed</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="outline" onClick={() => setActive(r)}>
                              Review
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-muted-foreground"
                              onClick={() => void removeRouted(r.transaction_id)}
                              aria-label="Dismiss from queue"
                              title="Dismiss from queue"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card className="min-w-0">
        <CardHeader className="flex-row flex-wrap items-end justify-between gap-4 space-y-0">
          <div>
            <CardTitle>Investigation queue</CardTitle>
            <CardDescription>Highest risk first · mark each as confirmed fraud or false positive</CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="risk">Risk</Label>
              <Select value={risk || 'all'} onValueChange={(v) => setRisk(v === 'all' ? '' : v)}>
                <SelectTrigger id="risk" className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All risk</SelectItem>
                  {RISK_LEVELS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rtype">Type</Label>
              <Select value={txnType || 'all'} onValueChange={(v) => setTxnType(v === 'all' ? '' : v)}>
                <SelectTrigger id="rtype" className="w-[140px]">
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
            <p className="text-sm text-destructive">Couldn't load the investigation queue.</p>
          ) : loading ? (
            <Skeleton className="h-[360px] w-full" />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No transactions match these filters.</p>
          ) : (
            <div className="max-h-[560px] overflow-y-auto overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Transaction</TableHead>
                    <TableHead>Risk</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Triggered rules</TableHead>
                    <TableHead>Dest history</TableHead>
                    <TableHead>Verdict</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const review = reviews[r.transaction_id];
                    return (
                      <TableRow key={r.transaction_id}>
                        <TableCell className="font-mono text-xs">{shortId(r.transaction_id)}</TableCell>
                        <TableCell>
                          <RiskBadge level={r.risk_level} />
                        </TableCell>
                        <TableCell className="text-sm">{r.transaction_type}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.amount)}</TableCell>
                        <TableCell>
                          <div
                            className="max-w-[240px] truncate text-xs text-muted-foreground"
                            title={r.rules}
                          >
                            {r.rules || '—'}
                          </div>
                        </TableCell>
                        <TableCell>
                          {r.dest_has_fraud_history ? (
                            <span className="text-xs font-medium text-destructive">
                              {fmt.int(r.dest_fraud_txn_count)} prior fraud
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">Clean</span>
                          )}
                        </TableCell>
                        <TableCell>{review ? <VerdictBadge verdict={review.verdict} /> : <span className="text-xs text-muted-foreground">Unreviewed</span>}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="outline" onClick={() => setActive(r)}>
                            Review
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ReviewDialog
        txn={active}
        review={active ? reviews[active.transaction_id] : undefined}
        onClose={() => setActive(null)}
        onSave={saveVerdict}
        onClear={clearVerdict}
      />
    </div>
  );
}

function ReviewDialog({
  txn,
  review,
  onClose,
  onSave,
  onClear,
}: {
  txn: SuspiciousTxn | null;
  review?: Review;
  onClose: () => void;
  onSave: (txn: SuspiciousTxn, verdict: Verdict, notes: string) => Promise<void>;
  onClear: (id: string) => Promise<void>;
}) {
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState<Verdict | null>(null);

  useEffect(() => {
    setNotes(review?.notes ?? '');
  }, [review, txn]);

  const submit = async (verdict: Verdict) => {
    if (!txn) return;
    setSaving(verdict);
    await onSave(txn, verdict, notes);
    setSaving(null);
    onClose();
  };

  return (
    <Dialog open={txn != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        {txn ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RiskBadge level={txn.risk_level} />
                <span className="font-mono text-sm">{shortId(txn.transaction_id, 12, 6)}</span>
              </DialogTitle>
              <DialogDescription>
                Decide whether this flagged transaction is genuinely fraudulent or a false positive.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <Detail label="Type" value={txn.transaction_type} />
                <Detail label="Amount" value={fmt.currencyExact(txn.amount)} />
                <Detail label="Origin" value={shortId(txn.orig_account_id, 10, 6)} mono />
                <Detail label="Destination" value={shortId(txn.dest_account_id, 10, 6)} mono />
                {txn.source === 'live' ? (
                  <Detail label="Model score" value={fmt.percent(txn.fraud_score ?? 0)} />
                ) : (
                  <Detail label="Risk score" value={String(txn.risk_score)} />
                )}
                <Detail
                  label="Destination history"
                  value={txn.dest_has_fraud_history ? `${fmt.int(txn.dest_fraud_txn_count)} prior fraud` : 'Clean'}
                />
              </div>
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {txn.source === 'live' ? 'Why flagged' : 'Triggered rules'}
                </p>
                {txn.source === 'live' ? (
                  <p className="text-xs text-muted-foreground">
                    Flagged by the ML scoring model and routed from the live feed — no rule-engine signals.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {txn.rules ? (
                      txn.rules.split(', ').map((rule) => (
                        <Badge key={rule} variant="secondary" className="text-xs">
                          {rule}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">None</span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs">
                <span className="text-muted-foreground">Ground-truth label (simulated):</span>
                <FraudBadge isFraud={txn.is_fraud} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notes">Notes</Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Why is this fraud or a false positive?"
                  rows={3}
                />
              </div>
              {review ? (
                <p className="text-xs text-muted-foreground">
                  Last reviewed by {review.reviewed_by} — current verdict <VerdictBadge verdict={review.verdict} />
                </p>
              ) : null}
            </div>

            <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => void submit('confirmed_fraud')}
                  disabled={saving != null}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  <ShieldAlert className="mr-2 h-4 w-4" /> Confirm fraud
                </Button>
                <Button
                  onClick={() => void submit('false_positive')}
                  disabled={saving != null}
                  className="bg-success text-success-foreground hover:bg-success/90"
                >
                  <ShieldCheck className="mr-2 h-4 w-4" /> False positive
                </Button>
                <Button variant="outline" onClick={() => void submit('needs_more_info')} disabled={saving != null}>
                  <HelpCircle className="mr-2 h-4 w-4" /> Needs info
                </Button>
              </div>
              {review ? (
                <Button
                  variant="ghost"
                  onClick={async () => {
                    await onClear(txn.transaction_id);
                    onClose();
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-sm text-foreground ${mono ? 'font-mono' : ''}`}>{value}</p>
    </div>
  );
}

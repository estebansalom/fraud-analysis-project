import { useMemo } from 'react';
import {
  useAnalyticsQuery,
  BarChart,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { KpiTile } from '../components/ui-bits';
import { fmt, num, shortId, COLOR } from '../lib/format';
import type { MuleAccount } from '../lib/types';
import { useDatasetParams } from '../lib/dataset';

export default function MulePage() {
  const dataset = useDatasetParams();
  const { data, loading, error } = useAnalyticsQuery('mule_accounts', dataset);
  const rows = Array.isArray(data) ? (data as MuleAccount[]) : [];

  const totals = useMemo(() => {
    let fraudAmount = 0;
    let fraudTxns = 0;
    for (const r of rows) {
      fraudAmount += num(r.fraud_amount);
      fraudTxns += num(r.fraud_txn_count);
    }
    return { accounts: rows.length, fraudAmount, fraudTxns };
  }, [rows]);

  const chartData = useMemo(
    () =>
      rows.slice(0, 10).map((r) => ({
        account: shortId(r.dest_account_id, 6, 4),
        fraud_amount: num(r.fraud_amount),
      })),
    [rows],
  );

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">Destination &amp; mule-account risk</h1>
        <p className="text-sm text-muted-foreground">
          Receiving accounts with confirmed fraud history or high inbound fan-in
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiTile label="Risky accounts" value={fmt.int(totals.accounts)} loading={loading} sub="With fraud history" />
        <KpiTile label="Fraud received" value={fmt.currency(totals.fraudAmount)} tone="fraud" loading={loading} sub="Across these accounts" />
        <KpiTile label="Fraud transactions" value={fmt.int(totals.fraudTxns)} tone="warning" loading={loading} sub="Inbound fraudulent" />
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Top destination accounts by fraud received</CardTitle>
          <CardDescription>Value of confirmed fraud flowing into each account (top 10)</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-[320px] w-full" />
          ) : chartData.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No high-risk destination accounts found.</p>
          ) : (
            <BarChart
              data={chartData}
              orientation="horizontal"
              xKey="account"
              yKey="fraud_amount"
              height={340}
              colors={[COLOR.fraud]}
              ariaLabel="Top destination accounts by value of fraud received"
              valueFormatter={(v) => fmt.currency(v)}
            />
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Account risk detail</CardTitle>
          <CardDescription>Sorted by fraud value received</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-destructive">Couldn't load destination-account risk.</p>
          ) : loading ? (
            <Skeleton className="h-[360px] w-full" />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No high-risk destination accounts found.</p>
          ) : (
            <div className="max-h-[520px] overflow-y-auto overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Inbound txns</TableHead>
                    <TableHead className="text-right">Senders</TableHead>
                    <TableHead className="text-right">Fraud txns</TableHead>
                    <TableHead className="text-right">Fraud received</TableHead>
                    <TableHead className="text-right">Fraud rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.dest_account_id}>
                      <TableCell className="font-mono text-xs">{shortId(r.dest_account_id)}</TableCell>
                      <TableCell className="text-sm">{r.dest_account_type}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.int(r.inbound_txn_count)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.int(r.distinct_sender_count)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium text-destructive">
                        {fmt.int(r.fraud_txn_count)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.fraud_amount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.percent(r.fraud_rate)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

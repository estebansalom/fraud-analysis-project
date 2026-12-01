import { useMemo, useState } from 'react';
import {
  useAnalyticsQuery,
  ScatterChart,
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
import { sql } from '@databricks/appkit-ui/js';
import { FraudBadge } from '../components/ui-bits';
import GenieAssistant from '../components/GenieAssistant';
import { fmt, num, shortId, COLOR } from '../lib/format';
import type { ExploreTxn } from '../lib/types';
import { useDatasetParams } from '../lib/dataset';

const TYPES = ['TRANSFER', 'CASH_OUT', 'CASH_IN', 'PAYMENT', 'DEBIT'];

export default function ExplorePage() {
  const [txnType, setTxnType] = useState('');
  const [fraudFilter, setFraudFilter] = useState('all');
  const [minAmount, setMinAmount] = useState('0');
  const [account, setAccount] = useState('');
  const [accountInput, setAccountInput] = useState('');

  const dataset = useDatasetParams();
  const params = useMemo(
    () => ({
      ...dataset,
      txn_type: sql.string(txnType),
      fraud_filter: sql.string(fraudFilter),
      min_amount: sql.number(Number(minAmount) || 0),
      account: sql.string(account.trim()),
    }),
    [dataset, txnType, fraudFilter, minAmount, account],
  );
  const scatterParams = useMemo(
    () => ({ ...dataset, txn_type: sql.string(txnType), fraud_filter: sql.string(fraudFilter) }),
    [dataset, txnType, fraudFilter],
  );

  const { data, loading, error } = useAnalyticsQuery('explore_transactions', params);
  const rows = Array.isArray(data) ? (data as ExploreTxn[]) : [];

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">Explore transactions</h1>
        <p className="text-sm text-muted-foreground">
          Filter and inspect scored transactions — fraudulent and valid
        </p>
      </header>

      <GenieAssistant />

      <Card className="min-w-0">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="type">Type</Label>
            <Select value={txnType || 'all'} onValueChange={(v) => setTxnType(v === 'all' ? '' : v)}>
              <SelectTrigger id="type" className="w-[150px]">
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
          <div className="space-y-1.5">
            <Label htmlFor="class">Class</Label>
            <Select value={fraudFilter} onValueChange={setFraudFilter}>
              <SelectTrigger id="class" className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="fraud">Fraud only</SelectItem>
                <SelectItem value="valid">Valid only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="amount">Min amount</Label>
            <Input
              id="amount"
              type="number"
              inputMode="numeric"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="w-[140px]"
            />
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setAccount(accountInput);
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="account">Account ID</Label>
              <Input
                id="account"
                placeholder="orig or dest account"
                value={accountInput}
                onChange={(e) => setAccountInput(e.target.value)}
                className="w-[220px]"
              />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
            {account ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setAccount('');
                  setAccountInput('');
                }}
              >
                Clear
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Amount vs. model score</CardTitle>
          <CardDescription>Each point is a transaction (up to 600) · x: amount, y: fraud score</CardDescription>
        </CardHeader>
        <CardContent>
          <ScatterChart
            queryKey="explore_scatter"
            parameters={scatterParams}
            xKey="amount"
            yKey="fraud_score"
            height={280}
            symbolSize={6}
            colors={[fraudFilter === 'valid' ? COLOR.valid : fraudFilter === 'fraud' ? COLOR.fraud : COLOR.primary]}
            ariaLabel="Transaction amount versus model fraud score"
            valueFormatter={(v, field) => (field === 'amount' ? fmt.currency(v) : fmt.score(v))}
          />
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Transactions</CardTitle>
          <CardDescription>
            {loading ? 'Loading…' : `${rows.length} match${rows.length === 1 ? '' : 'es'} (top 300 by score)`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-destructive">Couldn't load transactions.</p>
          ) : loading ? (
            <Skeleton className="h-[320px] w-full" />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No transactions match these filters. Try widening the amount or clearing the account.
            </p>
          ) : (
            <div className="max-h-[480px] overflow-y-auto overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Transaction</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Score</TableHead>
                    <TableHead>Origin</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead>Class</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const score = num(r.fraud_score);
                    return (
                      <TableRow key={r.transaction_id}>
                        <TableCell className="font-mono text-xs">{shortId(r.transaction_id)}</TableCell>
                        <TableCell className="text-sm">{r.transaction_type}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.amount)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          <span className={score >= 0.5 ? 'font-semibold text-destructive' : 'text-foreground'}>
                            {fmt.score(r.fraud_score)}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{shortId(r.orig_account_id)}</TableCell>
                        <TableCell className="font-mono text-xs">{shortId(r.dest_account_id)}</TableCell>
                        <TableCell>
                          <FraudBadge isFraud={r.is_fraud} />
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
    </div>
  );
}

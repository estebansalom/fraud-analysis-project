import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import {
  BarChart,
  LineChart,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@databricks/appkit-ui/react';
import { KpiTile } from '../components/ui-bits';
import { fmt, num, COLOR } from '../lib/format';
import type { FraudKpis } from '../lib/types';
import { useDatasetParams } from '../lib/dataset';

export default function OverviewPage() {
  const dataset = useDatasetParams();
  const { data, loading } = useAnalyticsQuery('fraud_kpis', dataset);
  const k = (Array.isArray(data) ? (data as FraudKpis[])[0] : undefined) ?? undefined;

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">Fraud overview</h1>
        <p className="text-sm text-muted-foreground">
          Confirmed fraud across all processed transactions · rule- and model-based detection
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiTile label="Transactions" value={fmt.count(k?.total_txns)} loading={loading} sub="Total processed" />
        <KpiTile
          label="Confirmed fraud"
          value={fmt.int(k?.fraud_count)}
          tone="fraud"
          loading={loading}
          sub="Labelled fraudulent"
        />
        <KpiTile
          label="Fraud losses"
          value={fmt.currency(k?.fraud_amount)}
          tone="fraud"
          loading={loading}
          sub="Value of fraud"
        />
        <KpiTile
          label="Fraud rate"
          value={fmt.percent(k?.fraud_rate)}
          tone="warning"
          loading={loading}
          sub="Share of transactions"
        />
        <KpiTile
          label="Rule detection"
          value={fmt.percent(k?.rule_detection_rate)}
          tone="success"
          loading={loading}
          sub={`Legacy flag ${fmt.percent(k?.legacy_detection_rate)}`}
        />
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Confirmed fraud per day</CardTitle>
          <CardDescription>Count of fraudulent transactions by simulated day</CardDescription>
        </CardHeader>
        <CardContent>
          <LineChart
            queryKey="fraud_trend"
            parameters={dataset}
            xKey="day_label"
            yKey="frauds"
            height={320}
            smooth={false}
            colors={[COLOR.fraud]}
            ariaLabel="Confirmed fraud transactions per simulated day"
            valueFormatter={(v) => fmt.int(v)}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-12 gap-4 lg:gap-6">
        <Card className="col-span-12 lg:col-span-6 min-w-0">
          <CardHeader>
            <CardTitle>Fraud by transaction type</CardTitle>
            <CardDescription>Confirmed fraud count per type</CardDescription>
          </CardHeader>
          <CardContent>
            <BarChart
              queryKey="fraud_by_type"
              parameters={dataset}
              orientation="horizontal"
              xKey="transaction_type"
              yKey="frauds"
              height={300}
              colorPalette="categorical"
              colors={[COLOR.primary]}
              ariaLabel="Confirmed fraud count by transaction type"
              valueFormatter={(v) => fmt.int(v)}
            />
          </CardContent>
        </Card>

        <Card className="col-span-12 lg:col-span-6 min-w-0">
          <CardHeader>
            <CardTitle>When fraud happens</CardTitle>
            <CardDescription>Fraud rate by hour of day (0–23)</CardDescription>
          </CardHeader>
          <CardContent>
            <BarChart
              queryKey="fraud_by_hour"
              parameters={dataset}
              orientation="vertical"
              xKey="hour"
              yKey="fraud_rate"
              height={300}
              colorPalette="categorical"
              colors={[COLOR.warning]}
              ariaLabel="Fraud rate by hour of day"
              valueFormatter={(v) => fmt.percent(v)}
            />
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Detection: the rule engine catches {fmt.percent(k?.rule_detection_rate)} of confirmed fraud vs{' '}
        {fmt.percent(k?.legacy_detection_rate)} for the legacy flag. Fraud losses total{' '}
        {fmt.currencyExact(num(k?.fraud_amount))}.
      </p>
    </div>
  );
}

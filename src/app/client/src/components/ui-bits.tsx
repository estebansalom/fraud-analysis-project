import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge, Card, CardContent, Skeleton } from '@databricks/appkit-ui/react';

/** Compact KPI tile composed from Card primitives. */
export function KpiTile({
  label,
  value,
  sub,
  tone = 'default',
  loading = false,
  live = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'default' | 'fraud' | 'success' | 'warning';
  loading?: boolean;
  /** Shows a pulsing dot and pops the value when it changes — for counters that update in real time. */
  live?: boolean;
}) {
  const valueTone =
    tone === 'fraud'
      ? 'text-destructive'
      : tone === 'success'
        ? 'text-success'
        : tone === 'warning'
          ? 'text-warning'
          : 'text-foreground';
  const accent =
    tone === 'fraud'
      ? 'bg-destructive'
      : tone === 'success'
        ? 'bg-success'
        : tone === 'warning'
          ? 'bg-warning'
          : 'bg-primary';

  // Briefly pop the number whenever it changes, so a live counter reads as actively ticking.
  const [bump, setBump] = useState(false);
  const prev = useRef(value);
  useEffect(() => {
    if (!live || prev.current === value) return;
    prev.current = value;
    setBump(true);
    const id = setTimeout(() => setBump(false), 450);
    return () => clearTimeout(id);
  }, [value, live]);

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className={`h-1 ${accent}`} aria-hidden="true" />
      <CardContent className="p-4 md:p-5">
        <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
          {live ? (
            <span className="h-1.5 w-1.5 rounded-full bg-success animate-live-pulse" aria-hidden="true" />
          ) : null}
        </p>
        {loading ? (
          <Skeleton className="mt-2 h-8 w-24" />
        ) : (
          <p
            className={`mt-1 origin-left text-2xl md:text-3xl font-semibold tabular-nums transition-transform duration-300 ${valueTone} ${
              bump ? 'scale-110' : 'scale-100'
            }`}
          >
            {value}
          </p>
        )}
        {sub != null && !loading ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}

const RISK_STYLES: Record<string, string> = {
  CRITICAL: 'bg-destructive/15 text-destructive border-destructive/30',
  HIGH: 'bg-warning/15 text-warning border-warning/30',
  MEDIUM: 'bg-primary/10 text-primary border-primary/25',
  LOW: 'bg-muted text-muted-foreground border-border',
};

export function RiskBadge({ level }: { level: string }) {
  const cls = RISK_STYLES[level?.toUpperCase()] ?? RISK_STYLES.LOW;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${cls}`}>
      {level}
    </span>
  );
}

export function FraudBadge({ isFraud }: { isFraud: number }) {
  return isFraud === 1 ? (
    <Badge className="bg-destructive text-destructive-foreground hover:bg-destructive">Fraud</Badge>
  ) : (
    <Badge variant="outline" className="border-success/40 text-success">
      Valid
    </Badge>
  );
}

const VERDICT_LABEL: Record<string, string> = {
  confirmed_fraud: 'Confirmed fraud',
  false_positive: 'False positive',
  needs_more_info: 'Needs more info',
};
const VERDICT_STYLE: Record<string, string> = {
  confirmed_fraud: 'bg-destructive/15 text-destructive border-destructive/30',
  false_positive: 'bg-success/15 text-success border-success/30',
  needs_more_info: 'bg-warning/15 text-warning border-warning/30',
};

export function VerdictBadge({ verdict }: { verdict: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${
        VERDICT_STYLE[verdict] ?? 'bg-muted text-muted-foreground border-border'
      }`}
    >
      {VERDICT_LABEL[verdict] ?? verdict}
    </span>
  );
}

export const verdictLabel = (v: string) => VERDICT_LABEL[v] ?? v;

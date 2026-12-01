const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const guard =
  (f: (n: number) => string) =>
  (v: string | number | null | undefined): string =>
    v == null || !Number.isFinite(Number(v)) ? '—' : f(Number(v));

export const fmt = {
  count: guard((n) => compact.format(n)),
  int: guard((n) => whole.format(n)),
  currency: guard((n) => money.format(n)),
  currencyExact: guard(
    (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  ),
  // input is a 0–1 ratio
  percent: guard((n) => `${(n * 100).toFixed(1)}%`),
  percent0: guard((n) => `${Math.round(n * 100)}%`),
  // model score is already 0–1
  score: guard((n) => `${(n * 100).toFixed(1)}%`),
};

export const num = (v: string | number | null | undefined): number => Number(v ?? 0);

// Semantic chart colors. ECharts/zrender can't resolve CSS vars and only parses
// COMMA-separated hsl() (not the space-separated CSS Color 4 form), so keep commas
// here — otherwise hover emphasis computes an invalid color and the element vanishes.
export const COLOR = {
  fraud: 'hsl(0, 72%, 52%)',
  valid: 'hsl(152, 55%, 42%)',
  primary: 'hsl(222, 74%, 50%)',
  amount: 'hsl(222, 74%, 50%)',
  warning: 'hsl(33, 92%, 48%)',
};

export function shortId(id: string | null | undefined, head = 8, tail = 4): string {
  if (!id) return '—';
  if (id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

export function formatTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

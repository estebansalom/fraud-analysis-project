import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart,
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Skeleton,
  Progress,
} from '@databricks/appkit-ui/react';
import { Play, RefreshCw, CircleAlert, Activity, Bell, BellOff, Pin, ClipboardCheck, Check } from 'lucide-react';
import { KpiTile } from '../components/ui-bits';
import { fmt, num, shortId, formatTime, COLOR } from '../lib/format';
import { useLiveStream, type FeedItem } from '../lib/live-stream';

type RunState = 'idle' | 'starting' | 'running' | 'error';

export default function LivePage() {
  const {
    live,
    setLive,
    minScore,
    setMinScore,
    sound,
    toggleSound,
    alertText,
    agg,
    dist,
    poolReady,
    flaggedFeed,
    streamFeed,
    rate,
    routed,
    routeToReview,
    routeAll,
    clearFlagged,
    filteredPoolEmpty,
    allFlaggedRouted,
    awaitingNew,
  } = useLiveStream();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">Real-time scoring</h1>
          <p className="text-sm text-muted-foreground">
            Transactions streaming through the fraud model · last scored {formatTime(agg?.last_scored_at)}
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${live ? 'bg-success animate-live-pulse' : 'bg-muted-foreground'}`}
          />
          <span className="text-sm text-foreground">{live ? 'Live' : 'Paused'}</span>
          <Switch checked={live} onCheckedChange={setLive} aria-label="Toggle live stream" />
        </div>
      </header>

      <SimulationPanel />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile label="Scored" value={fmt.int(agg?.scored)} sub="Processed by model" live />
        <KpiTile label="Flagged by model" value={fmt.int(agg?.predicted_fraud)} tone="fraud" sub="Predicted fraud" live />
        <KpiTile label="Fraud caught" value={fmt.int(agg?.fraud_caught)} tone="warning" sub="Flagged & truly fraud" live />
        <KpiTile
          label="Throughput"
          value={`${rate.toFixed(1)}/s`}
          tone="success"
          sub={live ? 'Streaming rate' : 'Paused'}
        />
      </div>

      <p className="text-xs text-muted-foreground -mt-4">
        Model quality over {fmt.int(agg?.scored)} scored transactions: precision {fmt.percent(agg?.precision_rate)} ·
        accuracy {fmt.percent(agg?.accuracy)} · {fmt.int(agg?.predicted_fraud)} flagged.
      </p>

      <div className="grid grid-cols-12 gap-4 lg:gap-6">
        <Card className="col-span-12 lg:col-span-7 min-w-0">
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <div className="flex items-center gap-2">
              <Activity className={`h-4 w-4 ${live ? 'text-success' : 'text-muted-foreground'}`} />
              <div>
                <CardTitle>Live scoring feed</CardTitle>
                <CardDescription>Each transaction as the model scores it</CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                onClick={toggleSound}
                aria-pressed={sound}
                aria-label={sound ? 'Mute fraud alert sound' : 'Play a sound when fraud is flagged'}
                title={sound ? 'Mute fraud alert sound' : 'Play a sound when fraud is flagged'}
              >
                {sound ? (
                  <Bell className="h-4 w-4 text-primary" />
                ) : (
                  <BellOff className="h-4 w-4 text-muted-foreground" />
                )}
              </Button>
              <Select value={minScore} onValueChange={setMinScore}>
                <SelectTrigger className="w-[150px]" aria-label="Filter the feed by score">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">All scores</SelectItem>
                  <SelectItem value="0.5">Flagged (≥ 50%)</SelectItem>
                  <SelectItem value="0.8">High risk (≥ 80%)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <p className="sr-only" role="status" aria-live="polite">
              {alertText}
            </p>
            {!poolReady ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : (
              <div className="min-h-[520px] space-y-3">
                {flaggedFeed.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-destructive">
                        <Pin className="h-3.5 w-3.5" />
                        Flagged — pinned
                        <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
                          {flaggedFeed.length}
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs text-primary"
                          onClick={routeAll}
                          disabled={allFlaggedRouted}
                        >
                          {allFlaggedRouted ? 'All sent to review' : 'Send all to review'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs text-muted-foreground"
                          onClick={clearFlagged}
                        >
                          Clear
                        </Button>
                      </div>
                    </div>
                    <ul className="max-h-72 space-y-1.5 overflow-y-auto overflow-x-auto pr-1">
                      {flaggedFeed.map((t) => (
                        <FeedRow
                          key={t._key}
                          txn={t}
                          onRoute={routeToReview}
                          routed={routed.has(t.transaction_id)}
                        />
                      ))}
                    </ul>
                    <div className="flex items-center gap-2 pt-1">
                      <div className="h-px flex-1 bg-border" />
                      <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Live stream</span>
                      <div className="h-px flex-1 bg-border" />
                    </div>
                  </div>
                )}
                {flaggedFeed.length === 0 && streamFeed.length === 0 ? (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    {filteredPoolEmpty
                      ? 'No transactions match this score filter yet.'
                      : !live
                        ? 'Stream paused. Toggle Live to resume.'
                        : awaitingNew
                          ? 'All caught up — start a simulation to stream newly scored transactions.'
                          : 'Waiting for scored transactions…'}
                  </p>
                ) : streamFeed.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Only flagged transactions match this filter right now.
                  </p>
                ) : (
                  <ul className="space-y-1.5 overflow-x-auto">
                    {streamFeed.map((t) => (
                      <FeedRow key={t._key} txn={t} />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-12 lg:col-span-5 min-w-0">
          <CardHeader>
            <CardTitle>Score distribution</CardTitle>
            <CardDescription>All scored transactions by model probability, split by true label</CardDescription>
          </CardHeader>
          <CardContent>
            {dist.length === 0 ? (
              <Skeleton className="h-[300px] w-full" />
            ) : (
              <BarChart
                data={dist}
                orientation="vertical"
                xKey="score"
                yKey={['valid', 'fraud']}
                stacked
                height={300}
                colors={[COLOR.valid, COLOR.fraud]}
                ariaLabel="Distribution of model fraud scores split by true label"
                valueFormatter={(v) => fmt.int(v)}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function FeedRow({
  txn,
  onRoute,
  routed,
}: {
  txn: FeedItem;
  onRoute?: (t: FeedItem) => void;
  routed?: boolean;
}) {
  const score = num(txn.fraud_score);
  const flagged = txn.predicted_fraud === 1;
  const pct = Math.round(score * 100);
  return (
    <li
      className={`flex items-center gap-3 rounded-md border px-3 py-2 ${
        flagged ? 'animate-flag-flash border-destructive/40 bg-destructive/5' : 'animate-stream-in bg-card'
      }`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${flagged ? 'bg-destructive' : 'bg-success'}`} />
      <span className="w-[86px] shrink-0 truncate font-mono text-xs text-muted-foreground">
        {shortId(txn.transaction_id, 6, 4)}
      </span>
      <span className="w-[76px] shrink-0 text-xs text-foreground">{txn.transaction_type}</span>
      <span className="w-[112px] shrink-0 text-right text-xs tabular-nums text-foreground">
        {fmt.currencyExact(txn.amount)}
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="h-1.5 w-full min-w-[40px] overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full ${flagged ? 'bg-destructive' : 'bg-success'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span
          className={`w-11 shrink-0 text-right text-xs tabular-nums ${
            flagged ? 'font-semibold text-destructive' : 'text-muted-foreground'
          }`}
        >
          {pct}%
        </span>
      </div>
      <span className="shrink-0">
        {flagged ? (
          <Badge className="bg-destructive text-destructive-foreground hover:bg-destructive">Flagged</Badge>
        ) : (
          <Badge variant="outline">Pass</Badge>
        )}
      </span>
      {onRoute ? (
        routed ? (
          <span className="flex w-[104px] shrink-0 items-center justify-end gap-1 text-xs text-success">
            <Check className="h-3.5 w-3.5" />
            In review
          </span>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-7 w-[104px] shrink-0 px-2 text-xs"
            onClick={() => onRoute(txn)}
          >
            <ClipboardCheck className="mr-1 h-3.5 w-3.5" />
            Send
          </Button>
        )
      ) : null}
    </li>
  );
}

// The jobs plugin returns the SDK's camelCase run shape.
interface JobRun {
  runId?: number;
  startTime?: number;
  state?: { lifeCycleState?: string; resultState?: string };
  tasks?: { state?: { lifeCycleState?: string; resultState?: string } }[];
}

// The Jobs API has no percent-complete, so we blend two signals: how many of the run's tasks have
// finished, and how long it's been running (the simulation takes ~4 min). We take the higher of the
// two and animate the bar smoothly toward it, then snap to 100% when the run succeeds.
function progressTarget(run: JobRun | undefined, startedAt: number): number {
  const tasks = run?.tasks;
  let tasksBased = 0;
  if (Array.isArray(tasks) && tasks.length) {
    const done = tasks.filter(
      (t) => t?.state?.lifeCycleState === 'TERMINATED' && t?.state?.resultState === 'SUCCESS',
    ).length;
    tasksBased = (done / tasks.length) * 95;
  }
  // Prefer the run's real start time from the Jobs API; fall back to when Start was clicked.
  const started = run?.startTime && run.startTime > 0 ? run.startTime : startedAt;
  const elapsed = started ? (Date.now() - started) / 1000 : 0;
  const timeBased = Math.min(92, 8 + (elapsed / (elapsed + 90)) * 84);
  return Math.max(tasksBased, timeBased);
}

function SimulationPanel() {
  const { kickRefresh } = useLiveStream();
  const [state, setState] = useState<RunState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [runId, setRunId] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const targetRef = useRef(0);
  const startedAtRef = useRef(0);
  const completedRef = useRef(false);
  // True once we've seen this run active (or started it), so a stale finished run read on mount
  // doesn't flash the bar to 100% or trigger a refresh for something we weren't watching.
  const sawActiveRef = useRef(false);
  // A freshly-triggered run takes a moment to appear in the runs list. We remember the run that was
  // latest *before* we clicked (prevRunId) and wait for a newer one, so the previous already-finished
  // run is never mistaken for ours.
  const awaitingOursRef = useRef(false);
  const prevRunIdRef = useRef<number | undefined>(undefined);
  const lastSeenRunIdRef = useRef<number | undefined>(undefined);

  const stopAnim = useCallback(() => {
    if (animRef.current) {
      clearInterval(animRef.current);
      animRef.current = null;
    }
  }, []);

  // Ease the visible bar toward the latest target so it glides instead of jumping.
  const ensureAnim = useCallback(() => {
    if (animRef.current) return;
    animRef.current = setInterval(() => {
      setProgress((cur) => {
        const t = targetRef.current;
        if (Math.abs(t - cur) < 0.4) {
          if (t >= 100) stopAnim();
          return t;
        }
        return cur + (t - cur) * 0.18;
      });
    }, 200);
  }, [stopAnim]);

  useEffect(() => () => stopAnim(), [stopAnim]);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/jobs/default/runs?limit=1');
      if (!res.ok) return;
      const body = (await res.json()) as { runs?: JobRun[] };
      const run = body.runs?.[0];
      const latestId = run?.runId;
      lastSeenRunIdRef.current = latestId;

      // Until a run newer than the pre-click one surfaces, keep showing "starting" and never treat
      // the previous (already-finished) run as ours.
      if (awaitingOursRef.current) {
        if (latestId == null || latestId === prevRunIdRef.current) {
          setState('running');
          targetRef.current = Math.max(targetRef.current, progressTarget(undefined, startedAtRef.current));
          ensureAnim();
          return;
        }
        awaitingOursRef.current = false;
      }

      const life = run?.state?.lifeCycleState;
      if (life === 'RUNNING' || life === 'PENDING' || life === 'QUEUED' || life === 'BLOCKED') {
        if (!startedAtRef.current) startedAtRef.current = Date.now();
        sawActiveRef.current = true;
        setState('running');
        targetRef.current = Math.max(targetRef.current, progressTarget(run, startedAtRef.current));
        ensureAnim();
        setMessage(`Run ${run?.runId ?? ''} is ${life.toLowerCase()}… scoring new transactions.`);
      } else if (life === 'TERMINATED' || life === 'INTERNAL_ERROR' || life === 'SKIPPED') {
        const result = run?.state?.resultState;
        if (!sawActiveRef.current) {
          // A previously-finished run read on mount — nothing to show for this session.
          setState('idle');
        } else if (result === 'SUCCESS') {
          targetRef.current = 100;
          ensureAnim();
          setState('idle');
          setMessage('Simulation complete — streaming the newly scored transactions below.');
          // Pull the fresh rows in now so the feed starts streaming them without waiting.
          if (!completedRef.current) {
            completedRef.current = true;
            kickRefresh();
          }
        } else {
          setState('error');
          setMessage(`Last run ended: ${result ?? life}.`);
        }
      }
    } catch {
      /* transient */
    }
  }, [ensureAnim, kickRefresh]);

  // Detect an already-running job on mount (e.g. after a reload or started by someone else).
  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // Poll while a run is in flight; the effect cleanup stops polling the moment it ends.
  useEffect(() => {
    if (state !== 'running') return;
    const id = setInterval(() => void refreshStatus(), 5000);
    return () => clearInterval(id);
  }, [state, refreshStatus]);

  const start = useCallback(async () => {
    setState('starting');
    setMessage('Requesting a simulation run…');
    completedRef.current = false;
    sawActiveRef.current = false;
    startedAtRef.current = Date.now();
    targetRef.current = 8;
    setProgress(4);
    ensureAnim();
    // Remember the latest run before we trigger, so we can recognise our new run when it appears.
    try {
      const prev = (await (await fetch('/api/jobs/default/runs?limit=1')).json()) as { runs?: JobRun[] };
      prevRunIdRef.current = prev?.runs?.[0]?.runId;
    } catch {
      prevRunIdRef.current = undefined;
    }
    awaitingOursRef.current = true;
    try {
      const res = await fetch('/api/jobs/default/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const text = await res.text();
        awaitingOursRef.current = false;
        stopAnim();
        setProgress(0);
        targetRef.current = 0;
        setState('error');
        setMessage(
          res.status === 403 || res.status === 404 || res.status === 500
            ? "Couldn't start the job. The app's service principal needs Can Manage Run on the Fraud Stream Simulation and Scoring job."
            : `Couldn't start the simulation (${res.status}). ${text.slice(0, 140)}`,
        );
        return;
      }
      const body = (await res.json()) as { runId?: number };
      setRunId(body.runId ?? null);
      sawActiveRef.current = true;
      setState('running');
      targetRef.current = 12;
      setMessage(`Simulation started${body.runId ? ` (run ${body.runId})` : ''}. Scoring incoming transactions…`);
    } catch {
      awaitingOursRef.current = false;
      stopAnim();
      setProgress(0);
      targetRef.current = 0;
      setState('error');
      setMessage('Network error while starting the simulation.');
    }
  }, [stopAnim, ensureAnim]);

  const busy = state === 'starting' || state === 'running';
  const done = state === 'idle' && completedRef.current && progress >= 99.5;
  const showBar = busy || progress > 0.5;

  return (
    <Card className="min-w-0 border-primary/30">
      <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 md:p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Fraud Stream Simulation &amp; Scoring</h2>
            {state === 'running' ? (
              <Badge className="bg-success text-success-foreground hover:bg-success">Running</Badge>
            ) : state === 'error' ? (
              <Badge className="bg-destructive text-destructive-foreground hover:bg-destructive">Attention</Badge>
            ) : done ? (
              <Badge className="bg-success text-success-foreground hover:bg-success">Complete</Badge>
            ) : (
              <Badge variant="outline">Idle</Badge>
            )}
          </div>
          <p className="max-w-2xl text-xs text-muted-foreground" aria-live="polite">
            {message ?? 'Start the job to stream fresh transactions through the model and watch them scored live.'}
          </p>
        </div>
        <Button onClick={() => void start()} disabled={busy}>
          {busy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
          {state === 'running' ? 'Simulation running' : state === 'starting' ? 'Starting…' : 'Start simulation'}
        </Button>
      </CardContent>
      {showBar ? (
        <div className="px-4 pb-4 md:px-5">
          <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
            <span>{done ? 'Scoring complete' : 'Simulating & scoring transactions…'}</span>
            <span className="tabular-nums">{Math.round(progress)}%</span>
          </div>
          <Progress
            value={progress}
            className="h-2"
            aria-label="Simulation job progress"
          />
        </div>
      ) : null}
      {state === 'error' ? (
        <div className="px-4 pb-4 md:px-5">
          <Alert variant="destructive">
            <CircleAlert className="h-4 w-4" />
            <AlertTitle>Simulation unavailable</AlertTitle>
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        </div>
      ) : null}
      {runId ? <span className="sr-only">Run {runId}</span> : null}
    </Card>
  );
}

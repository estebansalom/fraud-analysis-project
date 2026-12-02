import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { fmt, num } from './format';
import { useDatasetParams } from './dataset';
import type { ScoringKpis, ScoredTxn, ScoreBucket } from './types';

export type FeedItem = ScoredTxn & { _key: number };

interface ProcessedRow {
  transaction_id: string;
  transaction_type: string | null;
  amount: number | string | null;
  fraud_score: number | string | null;
  predicted_fraud: number | null;
  is_fraud: number | null;
  orig_account_id: string | null;
  dest_account_id: string | null;
  first_processed_at: string;
}

const FEED_CAP = 10;
// Flagged rows accumulate in a scrollable list so none are lost before an analyst
// routes them to review or clears them. Bounded to keep memory in check.
const FLAGGED_CAP = 100;

interface LiveStreamValue {
  live: boolean;
  setLive: Dispatch<SetStateAction<boolean>>;
  minScore: string;
  setMinScore: Dispatch<SetStateAction<string>>;
  sound: boolean;
  toggleSound: () => void;
  alertText: string;
  agg: ScoringKpis | null;
  dist: ScoreBucket[];
  poolReady: boolean;
  flaggedFeed: FeedItem[];
  streamFeed: FeedItem[];
  stats: { streamed: number; flagged: number; fraudCaught: number };
  rate: number;
  routed: Set<string>;
  routeToReview: (t: FeedItem) => void;
  routeAll: () => void;
  clearFlagged: () => void;
  filteredPoolEmpty: boolean;
  allFlaggedRouted: boolean;
  awaitingNew: boolean;
  kickRefresh: () => void;
}

const LiveStreamContext = createContext<LiveStreamValue | null>(null);

/**
 * Owns the real-time scoring engine at app scope so its feed, counters and
 * pinned flags survive navigation between pages (and keep running in the
 * background) instead of resetting every time the page remounts.
 */
export function LiveStreamProvider({ children }: { children: ReactNode }) {
  const [live, setLive] = useState(true);
  const [minScore, setMinScore] = useState('0');
  const [bgTick, setBgTick] = useState(0);
  const [sound, setSound] = useState(false);
  const [alertText, setAlertText] = useState('');

  // Background refresh of the underlying data — re-reads the warehouse aggregates and pool so the
  // live KPIs and feed reflect freshly scored transactions within a few seconds.
  useEffect(() => {
    const id = setInterval(() => setBgTick((t) => t + 1), 7000);
    return () => clearInterval(id);
  }, []);

  const dataset = useDatasetParams();
  const poolParams = useMemo(
    () => ({ ...dataset, refresh_tick: sql.number(bgTick), min_score: sql.number(0) }),
    [dataset, bgTick],
  );
  const aggParams = useMemo(() => ({ ...dataset, refresh_tick: sql.number(bgTick) }), [dataset, bgTick]);

  const { data: kData } = useAnalyticsQuery('scoring_kpis', aggParams);
  const { data: poolData } = useAnalyticsQuery('scored_stream', poolParams);
  const { data: distData } = useAnalyticsQuery('score_distribution', aggParams);

  // Sticky snapshots: only replace when fresh data arrives, so nothing ever flashes to a loading state.
  const [agg, setAgg] = useState<ScoringKpis | null>(null);
  const [dist, setDist] = useState<ScoreBucket[]>([]);
  const poolRef = useRef<ScoredTxn[]>([]);
  const [poolReady, setPoolReady] = useState(false);
  // Have we restored what's already been processed? We only start streaming once we know, so the
  // feed never replays transactions that were already scored and shown in an earlier session.
  const [restored, setRestored] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);
  // Only ever stream transactions we have not shown before: `queue` holds not-yet-emitted rows in
  // chronological order; `seenIds` tracks every id ever queued so the pool is never looped over.
  const seenIdsRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<ScoredTxn[]>([]);
  // Transactions already routed to the review queue or reviewed. They are kept out of the live
  // feed entirely (both the mount restore and ongoing streaming) so handled items never reappear.
  const handledIdsRef = useRef<Set<string>>(new Set());
  // On the first pool read we baseline everything already scored (mark it seen without streaming it),
  // so the feed only ever streams transactions that appear afterwards — e.g. from a simulation run.
  const baselinedRef = useRef(false);

  useEffect(() => {
    if (Array.isArray(kData) && kData.length) setAgg((kData as ScoringKpis[])[0]);
  }, [kData]);
  useEffect(() => {
    if (Array.isArray(distData) && distData.length) setDist(distData as ScoreBucket[]);
  }, [distData]);
  useEffect(() => {
    if (!Array.isArray(poolData) || !poolData.length) return;
    poolRef.current = poolData as ScoredTxn[];
    setPoolReady(true);
    // Wait until we know what was already processed before deciding what counts as "new".
    if (!restored) return;
    const rows = poolData as ScoredTxn[];
    // First pass: everything already scored is the baseline — mark it seen but don't stream it.
    if (!baselinedRef.current) {
      for (const row of rows) if (row.transaction_id) seenIdsRef.current.add(row.transaction_id);
      baselinedRef.current = true;
      return;
    }
    // `poolData` is newest-first; enqueue unseen rows oldest-first so they stream in order.
    const fresh: ScoredTxn[] = [];
    for (const row of rows) {
      const id = row.transaction_id;
      if (
        !id ||
        seenIdsRef.current.has(id) ||
        persistedIdsRef.current.has(id) ||
        handledIdsRef.current.has(id)
      )
        continue;
      seenIdsRef.current.add(id);
      fresh.push(row);
    }
    if (fresh.length) {
      fresh.reverse();
      queueRef.current.push(...fresh);
      setQueuedCount(queueRef.current.length);
    }
  }, [poolData, restored]);

  // Streaming engine ---------------------------------------------------------
  const [flaggedFeed, setFlaggedFeed] = useState<FeedItem[]>([]);
  const [streamFeed, setStreamFeed] = useState<FeedItem[]>([]);
  // Durable processed-volume counters, sourced from Lakebase (survive reloads, shared across analysts).
  const [processed, setProcessed] = useState({ total: 0, flagged: 0, fraudCaught: 0 });
  const [routed, setRouted] = useState<Set<string>>(new Set());
  const [rate, setRate] = useState(0);

  const liveRef = useRef(live);
  const filterRef = useRef(minScore);
  const soundRef = useRef(sound);
  const keyRef = useRef(0);
  const emitTimesRef = useRef<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  // Persistence bookkeeping: ids already saved to Lakebase, and ones buffered for the next flush.
  const persistedIdsRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef<ScoredTxn[]>([]);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    liveRef.current = live;
  }, [live]);
  useEffect(() => {
    filterRef.current = minScore;
  }, [minScore]);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  // Short two-tone alert generated with Web Audio (no asset). Unlocked on the toggle click.
  const playAlert = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const start = ctx.currentTime;
    [988, 1319].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = start + i * 0.13;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }, []);

  const toggleSound = useCallback(() => {
    setSound((prev) => {
      const next = !prev;
      if (next) {
        if (!audioCtxRef.current && typeof AudioContext !== 'undefined') {
          audioCtxRef.current = new AudioContext();
        }
        if (audioCtxRef.current?.state === 'suspended') void audioCtxRef.current.resume();
      }
      return next;
    });
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const r = await fetch('/api/processed/stats');
      if (!r.ok) return;
      const s = (await r.json()) as { total?: number; flagged?: number; fraud_caught?: number };
      setProcessed({ total: s.total ?? 0, flagged: s.flagged ?? 0, fraudCaught: s.fraud_caught ?? 0 });
    } catch {
      /* transient */
    }
  }, []);

  const emitOne = useCallback(() => {
    const queue = queueRef.current;
    // Nothing new to show — stay idle until freshly scored transactions arrive (e.g. after a run).
    if (!queue.length) return;
    const picked = queue.shift() as ScoredTxn;
    setQueuedCount(queue.length);
    // Already routed/reviewed in the meantime — don't surface it in the feed again.
    if (handledIdsRef.current.has(picked.transaction_id)) return;
    const key = keyRef.current++;
    const entry = { ...picked, _key: key };
    // Persist every newly-seen transaction to Lakebase (independent of the display filter).
    if (!persistedIdsRef.current.has(picked.transaction_id) && !pendingIdsRef.current.has(picked.transaction_id)) {
      pendingIdsRef.current.add(picked.transaction_id);
      pendingRef.current.push(picked);
    }
    // Show it only if it clears the current score filter; flagged rows pin to their own list.
    const f = Number(filterRef.current);
    if (f === 0 || num(picked.fraud_score) >= f) {
      if (picked.predicted_fraud === 1) {
        setFlaggedFeed((prev) =>
          [entry, ...prev.filter((p) => p.transaction_id !== picked.transaction_id)].slice(0, FLAGGED_CAP),
        );
        if (soundRef.current) playAlert();
        setAlertText(
          `Fraud flagged — ${fmt.currencyExact(picked.amount)} ${picked.transaction_type} at ${Math.round(
            num(picked.fraud_score) * 100,
          )}%`,
        );
      } else {
        setStreamFeed((prev) =>
          [entry, ...prev.filter((p) => p.transaction_id !== picked.transaction_id)].slice(0, FEED_CAP),
        );
      }
    }
    const now = Date.now();
    const arr = emitTimesRef.current;
    arr.push(now);
    while (arr.length && now - arr[0] > 4000) arr.shift();
    setRate(arr.length / 4);
  }, [playAlert]);

  // Pool refresh burst: bump the background tick now and a few more times over ~90s, so freshly
  // scored transactions appear quickly after a simulation run finishes (instead of up to 15s later).
  const burstRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const kickRefresh = useCallback(() => {
    setBgTick((t) => t + 1);
    if (burstRef.current) clearInterval(burstRef.current);
    let n = 0;
    burstRef.current = setInterval(() => {
      setBgTick((t) => t + 1);
      n += 1;
      if (n >= 40 && burstRef.current) {
        clearInterval(burstRef.current);
        burstRef.current = null;
      }
    }, 2500);
  }, []);
  useEffect(
    () => () => {
      if (burstRef.current) clearInterval(burstRef.current);
    },
    [],
  );

  // Emit one transaction at a jittered cadence so it reads as a live flow, not a batch.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = 460 + Math.random() * 420;
      timer = setTimeout(() => {
        if (cancelled) return;
        if (liveRef.current) emitOne();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [emitOne]);

  // Decay the throughput readout so it falls to zero when paused or idle.
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      const arr = emitTimesRef.current;
      while (arr.length && now - arr[0] > 4000) arr.shift();
      setRate(arr.length / 4);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Restore the feed and counters from Lakebase on first mount, so a reload doesn't start from scratch.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Learn which transactions are already routed to review or reviewed, so handled items
        // are never restored into (or re-streamed onto) the live feed.
        const [queued, reviewed] = await Promise.all([
          fetch('/api/queue')
            .then((q) => (q.ok ? q.json() : []))
            .catch(() => []),
          fetch('/api/reviews')
            .then((q) => (q.ok ? q.json() : []))
            .catch(() => []),
        ]);
        if (cancelled) return;
        for (const q of Array.isArray(queued) ? queued : []) {
          if (q?.transaction_id) {
            handledIdsRef.current.add(q.transaction_id);
            seenIdsRef.current.add(q.transaction_id);
          }
        }
        for (const v of Array.isArray(reviewed) ? reviewed : []) {
          if (v?.transaction_id) {
            handledIdsRef.current.add(v.transaction_id);
            seenIdsRef.current.add(v.transaction_id);
          }
        }

        const r = await fetch('/api/processed?limit=80');
        if (!r.ok) return;
        const list = (await r.json()) as ProcessedRow[];
        if (cancelled || !Array.isArray(list) || list.length === 0) return;
        const flagged: FeedItem[] = [];
        const stream: FeedItem[] = [];
        for (const row of list) {
          persistedIdsRef.current.add(row.transaction_id);
          seenIdsRef.current.add(row.transaction_id);
          // Already routed to review or reviewed — keep it out of the live feed.
          if (handledIdsRef.current.has(row.transaction_id)) continue;
          const item: FeedItem = {
            transaction_id: row.transaction_id,
            transaction_type: row.transaction_type ?? '',
            amount: row.amount ?? 0,
            fraud_score: row.fraud_score ?? 0,
            predicted_fraud: row.predicted_fraud ?? 0,
            is_fraud: row.is_fraud ?? 0,
            orig_account_id: row.orig_account_id ?? '',
            dest_account_id: row.dest_account_id ?? '',
            step: 0,
            hour_of_day: 0,
            scored_at: row.first_processed_at,
            _key: keyRef.current++,
          };
          if (item.predicted_fraud === 1) {
            if (flagged.length < FLAGGED_CAP) flagged.push(item);
          } else if (stream.length < FEED_CAP) {
            stream.push(item);
          }
        }
        if (!cancelled) {
          if (flagged.length) setFlaggedFeed(flagged);
          if (stream.length) setStreamFeed(stream);
        }
      } catch {
        /* transient */
      } finally {
        // Whatever happened, we now know what was already processed — safe to start streaming new rows.
        if (!cancelled) setRestored(true);
      }
    })();
    void refreshStats();
    return () => {
      cancelled = true;
    };
  }, [refreshStats]);

  // Flush buffered processed rows to Lakebase in batches; refresh the durable counters after each save.
  useEffect(() => {
    const id = setInterval(() => {
      const batch = pendingRef.current.splice(0, 200);
      if (batch.length === 0) return;
      for (const t of batch) pendingIdsRef.current.delete(t.transaction_id);
      void (async () => {
        try {
          const res = await fetch('/api/processed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rows: batch.map((t) => ({
                transaction_id: t.transaction_id,
                transaction_type: t.transaction_type,
                amount: num(t.amount),
                fraud_score: num(t.fraud_score),
                predicted_fraud: t.predicted_fraud,
                is_fraud: t.is_fraud,
                orig_account_id: t.orig_account_id,
                dest_account_id: t.dest_account_id,
              })),
            }),
          });
          if (res.ok) {
            for (const t of batch) persistedIdsRef.current.add(t.transaction_id);
            void refreshStats();
          }
          // On failure the rows are simply re-buffered next time the pool cycles past them.
        } catch {
          /* transient */
        }
      })();
    }, 3000);
    return () => clearInterval(id);
  }, [refreshStats]);

  // Keep the durable counters fresh (also reflects rows other analysts persist).
  useEffect(() => {
    const id = setInterval(() => void refreshStats(), 15000);
    return () => clearInterval(id);
  }, [refreshStats]);

  const routeToReview = useCallback(async (t: FeedItem) => {
    try {
      const res = await fetch('/api/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_id: t.transaction_id,
          transaction_type: t.transaction_type,
          amount: num(t.amount),
          fraud_score: num(t.fraud_score),
          risk_level: num(t.fraud_score) >= 0.8 ? 'CRITICAL' : 'HIGH',
          is_fraud: t.is_fraud,
          orig_account_id: t.orig_account_id,
          dest_account_id: t.dest_account_id,
        }),
      });
      if (res.ok) {
        // Mark it handled and drop it from the live feed so it clears immediately and never
        // re-streams or gets restored on a later visit.
        handledIdsRef.current.add(t.transaction_id);
        seenIdsRef.current.add(t.transaction_id);
        setRouted((prev) => new Set(prev).add(t.transaction_id));
        setFlaggedFeed((prev) => prev.filter((p) => p.transaction_id !== t.transaction_id));
        setStreamFeed((prev) => prev.filter((p) => p.transaction_id !== t.transaction_id));
      }
    } catch {
      /* transient */
    }
  }, []);

  const routeAll = useCallback(() => {
    for (const t of flaggedFeed) {
      if (!routed.has(t.transaction_id)) void routeToReview(t);
    }
  }, [flaggedFeed, routed, routeToReview]);

  const clearFlagged = useCallback(() => setFlaggedFeed([]), []);

  const filteredPoolEmpty =
    poolReady && Number(minScore) > 0 && !poolRef.current.some((t) => num(t.fraud_score) >= Number(minScore));

  const allFlaggedRouted = flaggedFeed.length > 0 && flaggedFeed.every((t) => routed.has(t.transaction_id));

  // Caught up: we know what's processed, the pool is loaded, and there are no new transactions queued.
  const awaitingNew = restored && poolReady && queuedCount === 0;

  const value: LiveStreamValue = {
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
    stats: { streamed: processed.total, flagged: processed.flagged, fraudCaught: processed.fraudCaught },
    rate,
    routed,
    routeToReview,
    routeAll,
    clearFlagged,
    filteredPoolEmpty,
    allFlaggedRouted,
    awaitingNew,
    kickRefresh,
  };

  return <LiveStreamContext.Provider value={value}>{children}</LiveStreamContext.Provider>;
}

export function useLiveStream(): LiveStreamValue {
  const ctx = useContext(LiveStreamContext);
  if (!ctx) throw new Error('useLiveStream must be used within LiveStreamProvider');
  return ctx;
}

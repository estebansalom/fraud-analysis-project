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
const FLAGGED_CAP = 6;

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

  // Background refresh of the underlying data — slow and quiet; the visible stream is driven client-side.
  useEffect(() => {
    const id = setInterval(() => setBgTick((t) => t + 1), 15000);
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

  useEffect(() => {
    if (Array.isArray(kData) && kData.length) setAgg((kData as ScoringKpis[])[0]);
  }, [kData]);
  useEffect(() => {
    if (Array.isArray(distData) && distData.length) setDist(distData as ScoreBucket[]);
  }, [distData]);
  useEffect(() => {
    if (Array.isArray(poolData) && poolData.length) {
      poolRef.current = poolData as ScoredTxn[];
      setPoolReady(true);
    }
  }, [poolData]);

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
  const idxRef = useRef(0);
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
    const pool = poolRef.current;
    if (!pool.length) return;
    const f = Number(filterRef.current);
    let item: ScoredTxn | null = null;
    for (let tries = 0; tries < pool.length; tries++) {
      const cand = pool[idxRef.current % pool.length];
      idxRef.current += 1;
      if (f === 0 || num(cand.fraud_score) >= f) {
        item = cand;
        break;
      }
    }
    if (!item) return;
    const picked = item;
    const key = keyRef.current++;
    const entry = { ...picked, _key: key };
    // Flagged transactions are pinned to their own list so pass-through traffic never scrolls them off.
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
    // Buffer first-seen transactions for durable persistence to Lakebase.
    if (!persistedIdsRef.current.has(picked.transaction_id) && !pendingIdsRef.current.has(picked.transaction_id)) {
      pendingIdsRef.current.add(picked.transaction_id);
      pendingRef.current.push(picked);
    }
    const now = Date.now();
    const arr = emitTimesRef.current;
    arr.push(now);
    while (arr.length && now - arr[0] > 4000) arr.shift();
    setRate(arr.length / 4);
  }, [playAlert]);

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
        const r = await fetch('/api/processed?limit=80');
        if (!r.ok) return;
        const list = (await r.json()) as ProcessedRow[];
        if (cancelled || !Array.isArray(list) || list.length === 0) return;
        const flagged: FeedItem[] = [];
        const stream: FeedItem[] = [];
        for (const row of list) {
          persistedIdsRef.current.add(row.transaction_id);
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
      if (res.ok) setRouted((prev) => new Set(prev).add(t.transaction_id));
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
  };

  return <LiveStreamContext.Provider value={value}>{children}</LiveStreamContext.Provider>;
}

export function useLiveStream(): LiveStreamValue {
  const ctx = useContext(LiveStreamContext);
  if (!ctx) throw new Error('useLiveStream must be used within LiveStreamProvider');
  return ctx;
}

import { createApp, server, analytics, jobs, lakebase, genie } from '@databricks/appkit';
import type { Request } from 'express';
import { z } from 'zod';

const VERDICTS = ['confirmed_fraud', 'false_positive', 'needs_more_info'] as const;

const upsertSchema = z.object({
  transaction_id: z.string().min(1).max(256),
  verdict: z.enum(VERDICTS),
  risk_level: z.string().max(32).optional(),
  amount: z.number().finite().optional(),
  notes: z.string().max(2000).optional(),
});

// An item routed into the review queue from the live scoring feed.
const queueSchema = z.object({
  transaction_id: z.string().min(1).max(256),
  transaction_type: z.string().max(32).optional(),
  amount: z.number().finite().optional(),
  fraud_score: z.number().finite().optional(),
  risk_level: z.string().max(32).optional(),
  is_fraud: z.number().int().optional(),
  orig_account_id: z.string().max(256).optional(),
  dest_account_id: z.string().max(256).optional(),
});

// A scored transaction that has streamed through the live console.
const processedRowSchema = z.object({
  transaction_id: z.string().min(1).max(256),
  transaction_type: z.string().max(32).optional(),
  amount: z.number().finite().optional(),
  fraud_score: z.number().finite().optional(),
  predicted_fraud: z.number().int().optional(),
  is_fraud: z.number().int().optional(),
  orig_account_id: z.string().max(256).optional(),
  dest_account_id: z.string().max(256).optional(),
});
const processedBatchSchema = z.object({ rows: z.array(processedRowSchema).min(1).max(200) });

// Reject cross-origin state changes: the Origin hostname must match the app's own host.
function sameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  if (!origin) return true; // same-origin requests often omit Origin
  try {
    const originHost = new URL(origin).hostname;
    const fwd = req.get('x-forwarded-host');
    const host = (fwd ?? req.get('host') ?? '').split(',')[0].trim();
    const appHost = host.includes('://') ? new URL(host).hostname : host.split(':')[0];
    return originHost === appHost;
  } catch {
    return false;
  }
}

// Unity Catalog location of the pipeline's gold tables, set per target by the bundle
// (resources/fraud_analyst_hub.app.yml -> config.env). The client passes them to every
// analytics query as :catalog / :schema (bound through IDENTIFIER(), never concatenated).
const UC_NAME = /^[A-Za-z0-9_\-]{1,255}$/;
const DATASET = {
  catalog: process.env.FRAUD_CATALOG ?? '',
  schema: process.env.FRAUD_SCHEMA ?? '',
};

function analystEmail(req: Request): string {
  return req.get('x-forwarded-email') || req.get('x-forwarded-user') || 'local-dev@analyst';
}

await createApp({
  plugins: [server(), analytics(), jobs(), lakebase(), genie()],
  async onPluginsReady(appkit) {
    // Create the review schema if this role is allowed to (the deployed service principal owns it).
    const {
      rows: [{ can_ddl }],
    } = await appkit.lakebase.query(
      "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'fraud_review') THEN has_schema_privilege('fraud_review', 'CREATE') ELSE true END AS can_ddl",
    );
    if (can_ddl) {
      await appkit.lakebase.query(`
        CREATE SCHEMA IF NOT EXISTS fraud_review;
        CREATE TABLE IF NOT EXISTS fraud_review.verdicts (
          transaction_id TEXT PRIMARY KEY,
          verdict        TEXT NOT NULL CHECK (verdict IN ('confirmed_fraud', 'false_positive', 'needs_more_info')),
          risk_level     TEXT,
          amount         NUMERIC,
          notes          TEXT,
          reviewed_by    TEXT NOT NULL,
          reviewed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS fraud_review.queue (
          transaction_id   TEXT PRIMARY KEY,
          transaction_type TEXT,
          amount           NUMERIC,
          fraud_score      NUMERIC,
          risk_level       TEXT,
          is_fraud         INT,
          orig_account_id  TEXT,
          dest_account_id  TEXT,
          source           TEXT,
          routed_by        TEXT NOT NULL,
          routed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS fraud_review.processed (
          transaction_id     TEXT PRIMARY KEY,
          transaction_type   TEXT,
          amount             NUMERIC,
          fraud_score        NUMERIC,
          predicted_fraud    INT,
          is_fraud           INT,
          orig_account_id    TEXT,
          dest_account_id    TEXT,
          processed_by       TEXT,
          first_processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    }

    appkit.server.extend((app) => {
      // Where the gold tables live (used as :catalog / :schema by every analytics query).
      app.get('/api/config', (_req, res) => {
        if (!UC_NAME.test(DATASET.catalog) || !UC_NAME.test(DATASET.schema)) {
          res.status(500).json({ error: 'FRAUD_CATALOG / FRAUD_SCHEMA are not set to valid Unity Catalog names' });
          return;
        }
        res.json(DATASET);
      });

      // Who is signed in (for attribution on the review screen).
      app.get('/api/whoami', (req, res) => {
        res.json({ email: analystEmail(req) });
      });

      // All review verdicts (the queue is small; the client joins them by transaction_id).
      app.get('/api/reviews', async (_req, res) => {
        const { rows } = await appkit.lakebase.query(
          `SELECT transaction_id, verdict, risk_level, amount, notes, reviewed_by, reviewed_at, updated_at
           FROM fraud_review.verdicts
           ORDER BY updated_at DESC`,
        );
        res.json(rows);
      });

      // Verdict counts for the review summary tiles.
      app.get('/api/reviews/stats', async (_req, res) => {
        const { rows } = await appkit.lakebase.query(
          `SELECT verdict, COUNT(*)::int AS n FROM fraud_review.verdicts GROUP BY verdict`,
        );
        res.json(rows);
      });

      // Record (or update) an analyst's verdict on a flagged transaction.
      app.post('/api/reviews', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
        const parsed = upsertSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid review input' });
          return;
        }
        const { transaction_id, verdict, risk_level, amount, notes } = parsed.data;
        const { rows } = await appkit.lakebase.query(
          `INSERT INTO fraud_review.verdicts (transaction_id, verdict, risk_level, amount, notes, reviewed_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (transaction_id) DO UPDATE SET
             verdict = EXCLUDED.verdict,
             risk_level = EXCLUDED.risk_level,
             amount = EXCLUDED.amount,
             notes = EXCLUDED.notes,
             reviewed_by = EXCLUDED.reviewed_by,
             updated_at = NOW()
           RETURNING transaction_id, verdict, risk_level, amount, notes, reviewed_by, reviewed_at, updated_at`,
          [transaction_id, verdict, risk_level ?? null, amount ?? null, notes ?? null, analystEmail(req)],
        );
        res.status(201).json(rows[0]);
      });

      // Clear a verdict (back to unreviewed).
      app.delete('/api/reviews/:id', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
        const id = z.string().min(1).max(256).safeParse(req.params.id);
        if (!id.success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        await appkit.lakebase.query('DELETE FROM fraud_review.verdicts WHERE transaction_id = $1', [id.data]);
        res.status(204).send();
      });

      // Items routed into the review queue from the live scoring feed.
      app.get('/api/queue', async (_req, res) => {
        const { rows } = await appkit.lakebase.query(
          `SELECT transaction_id, transaction_type, amount, fraud_score, risk_level, is_fraud,
                  orig_account_id, dest_account_id, source, routed_by, routed_at
           FROM fraud_review.queue
           ORDER BY routed_at DESC`,
        );
        res.json(rows);
      });

      // Route a flagged transaction into the review queue.
      app.post('/api/queue', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
        const parsed = queueSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid queue input' });
          return;
        }
        const q = parsed.data;
        const { rows } = await appkit.lakebase.query(
          `INSERT INTO fraud_review.queue
             (transaction_id, transaction_type, amount, fraud_score, risk_level, is_fraud,
              orig_account_id, dest_account_id, source, routed_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'live-feed', $9)
           ON CONFLICT (transaction_id) DO UPDATE SET
             transaction_type = EXCLUDED.transaction_type,
             amount = EXCLUDED.amount,
             fraud_score = EXCLUDED.fraud_score,
             risk_level = EXCLUDED.risk_level,
             is_fraud = EXCLUDED.is_fraud,
             orig_account_id = EXCLUDED.orig_account_id,
             dest_account_id = EXCLUDED.dest_account_id,
             routed_by = EXCLUDED.routed_by,
             routed_at = NOW()
           RETURNING transaction_id, transaction_type, amount, fraud_score, risk_level, is_fraud,
                     orig_account_id, dest_account_id, source, routed_by, routed_at`,
          [
            q.transaction_id,
            q.transaction_type ?? null,
            q.amount ?? null,
            q.fraud_score ?? null,
            q.risk_level ?? null,
            q.is_fraud ?? null,
            q.orig_account_id ?? null,
            q.dest_account_id ?? null,
            analystEmail(req),
          ],
        );
        res.status(201).json(rows[0]);
      });

      // Remove an item from the review queue (dismissed or handled).
      app.delete('/api/queue/:id', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
        const id = z.string().min(1).max(256).safeParse(req.params.id);
        if (!id.success) {
          res.status(400).json({ error: 'Invalid id' });
          return;
        }
        await appkit.lakebase.query('DELETE FROM fraud_review.queue WHERE transaction_id = $1', [id.data]);
        res.status(204).send();
      });

      // Durable history of scored transactions that have streamed through the console.
      app.get('/api/processed', async (req, res) => {
        const limit = Math.min(Math.max(Number(req.query.limit) || 80, 1), 500);
        const { rows } = await appkit.lakebase.query(
          `SELECT transaction_id, transaction_type, amount, fraud_score, predicted_fraud, is_fraud,
                  orig_account_id, dest_account_id, first_processed_at
           FROM fraud_review.processed
           ORDER BY first_processed_at DESC
           LIMIT $1`,
          [limit],
        );
        res.json(rows);
      });

      // Processed-volume counters for the live KPIs (durable across sessions).
      app.get('/api/processed/stats', async (_req, res) => {
        const { rows } = await appkit.lakebase.query(
          `SELECT COUNT(*)::int AS total,
                  COALESCE(SUM(CASE WHEN predicted_fraud = 1 THEN 1 ELSE 0 END), 0)::int AS flagged,
                  COALESCE(SUM(CASE WHEN predicted_fraud = 1 AND is_fraud = 1 THEN 1 ELSE 0 END), 0)::int AS fraud_caught
           FROM fraud_review.processed`,
        );
        res.json(rows[0] ?? { total: 0, flagged: 0, fraud_caught: 0 });
      });

      // Paginated, filterable processed history for the history page.
      app.get('/api/processed/history', async (req, res) => {
        const klassRaw = String(req.query.klass ?? 'all');
        const klass = klassRaw === 'flagged' || klassRaw === 'pass' ? klassRaw : 'all';
        const type = String(req.query.type ?? '').slice(0, 32);
        const q = String(req.query.q ?? '').trim().slice(0, 64);
        const pattern = q ? `${q}%` : '';
        const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
        const offset = Math.max(Number(req.query.offset) || 0, 0);

        const { rows } = await appkit.lakebase.query(
          `SELECT transaction_id, transaction_type, amount, fraud_score, predicted_fraud, is_fraud,
                  orig_account_id, dest_account_id, processed_by, first_processed_at
           FROM fraud_review.processed
           WHERE ($1 = 'all' OR ($1 = 'flagged' AND predicted_fraud = 1) OR ($1 = 'pass' AND predicted_fraud = 0))
             AND ($2 = '' OR transaction_type = $2)
             AND ($3 = '' OR transaction_id ILIKE $3 OR orig_account_id ILIKE $3 OR dest_account_id ILIKE $3)
           ORDER BY first_processed_at DESC
           LIMIT $4 OFFSET $5`,
          [klass, type, pattern, limit, offset],
        );
        const { rows: cnt } = await appkit.lakebase.query(
          `SELECT COUNT(*)::int AS total
           FROM fraud_review.processed
           WHERE ($1 = 'all' OR ($1 = 'flagged' AND predicted_fraud = 1) OR ($1 = 'pass' AND predicted_fraud = 0))
             AND ($2 = '' OR transaction_type = $2)
             AND ($3 = '' OR transaction_id ILIKE $3 OR orig_account_id ILIKE $3 OR dest_account_id ILIKE $3)`,
          [klass, type, pattern],
        );
        res.json({ rows, total: cnt[0]?.total ?? 0 });
      });

      // Persist a batch of first-seen processed transactions (dedup by id, keep earliest).
      app.post('/api/processed', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
        const parsed = processedBatchSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid processed input' });
          return;
        }
        const email = analystEmail(req);
        const rows = parsed.data.rows;
        // Static SQL + column arrays via UNNEST — no SQL is built from request input.
        await appkit.lakebase.query(
          `INSERT INTO fraud_review.processed
             (transaction_id, transaction_type, amount, fraud_score, predicted_fraud, is_fraud,
              orig_account_id, dest_account_id, processed_by)
           SELECT t.transaction_id, t.transaction_type, t.amount, t.fraud_score, t.predicted_fraud,
                  t.is_fraud, t.orig_account_id, t.dest_account_id, $9
           FROM unnest($1::text[], $2::text[], $3::numeric[], $4::numeric[], $5::int[], $6::int[],
                       $7::text[], $8::text[])
             AS t(transaction_id, transaction_type, amount, fraud_score, predicted_fraud, is_fraud,
                  orig_account_id, dest_account_id)
           ON CONFLICT (transaction_id) DO NOTHING`,
          [
            rows.map((r) => r.transaction_id),
            rows.map((r) => r.transaction_type ?? null),
            rows.map((r) => r.amount ?? null),
            rows.map((r) => r.fraud_score ?? null),
            rows.map((r) => r.predicted_fraud ?? null),
            rows.map((r) => r.is_fraud ?? null),
            rows.map((r) => r.orig_account_id ?? null),
            rows.map((r) => r.dest_account_id ?? null),
            email,
          ],
        );
        res.status(201).json({ ok: true, received: rows.length });
      });
    });
  },
}).catch(console.error);

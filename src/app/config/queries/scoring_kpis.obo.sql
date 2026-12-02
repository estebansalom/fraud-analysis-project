-- Live model-scoring KPIs over simulated transactions scored by the fraud model.
-- :refresh_tick only forces a cache-busting re-read for the live view.
SELECT
  COUNT(*)                                                                      AS scored,
  SUM(predicted_fraud)                                                          AS predicted_fraud,
  SUM(is_fraud)                                                                 AS actual_fraud,
  CAST(AVG(fraud_score) AS DOUBLE)                                              AS avg_score,
  CAST(SUM(CASE WHEN predicted_fraud = is_fraud THEN 1 ELSE 0 END) AS DOUBLE)
    / NULLIF(COUNT(*), 0)                                                       AS accuracy,
  CAST(SUM(CASE WHEN predicted_fraud = 1 AND is_fraud = 1 THEN 1 ELSE 0 END) AS DOUBLE)
    / NULLIF(SUM(predicted_fraud), 0)                                           AS precision_rate,
  SUM(CASE WHEN predicted_fraud = 1 AND is_fraud = 1 THEN 1 ELSE 0 END)         AS fraud_caught,
  MAX(scored_at)                                                                AS last_scored_at
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = staging
-- @param schema STRING = fraud_detection
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_scored_transactions')
WHERE CAST(:refresh_tick AS INT) >= 0

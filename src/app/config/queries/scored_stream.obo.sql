-- Most recently scored transactions, newest first — the live incoming feed.
-- :refresh_tick forces a fresh read each poll; :min_score filters by model probability.
SELECT
  transaction_id,
  transaction_type,
  CAST(amount AS DOUBLE)       AS amount,
  CAST(fraud_score AS DOUBLE)  AS fraud_score,
  predicted_fraud,
  is_fraud,
  orig_account_id,
  dest_account_id,
  step,
  hour_of_day,
  scored_at
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_scored_transactions')
WHERE CAST(:refresh_tick AS INT) >= 0
  AND fraud_score >= :min_score
ORDER BY scored_at DESC, step DESC
LIMIT 220

-- Fraud count and rate by hour of day, to expose the night-time fraud pattern.
SELECT
  hour_of_day                                                  AS hour,
  SUM(fraud_count)                                             AS frauds,
  CAST(SUM(fraud_count) AS DOUBLE) / NULLIF(SUM(txn_count), 0) AS fraud_rate
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_fraud_summary')
GROUP BY hour_of_day
ORDER BY hour_of_day

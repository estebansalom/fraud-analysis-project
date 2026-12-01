-- Daily fraud volume and rate over the simulated period (1 step = 1 hour, event_day = simulated day).
SELECT
  event_day,
  CONCAT('Day ', LPAD(CAST(event_day AS STRING), 2, '0'))      AS day_label,
  SUM(txn_count)                                                AS txns,
  SUM(fraud_count)                                              AS frauds,
  CAST(SUM(fraud_amount) AS DOUBLE)                             AS fraud_amount,
  CAST(SUM(fraud_count) AS DOUBLE) / NULLIF(SUM(txn_count), 0)  AS fraud_rate
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_fraud_summary')
GROUP BY event_day
ORDER BY event_day

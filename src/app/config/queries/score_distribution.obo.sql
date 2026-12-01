-- Distribution of model fraud scores into 10% buckets, split by whether they were truly fraud.
SELECT
  LEAST(CAST(FLOOR(fraud_score * 10) AS INT), 9)                                         AS bucket_order,
  CONCAT(CAST(LEAST(CAST(FLOOR(fraud_score * 10) AS INT), 9) * 10 AS STRING), '%')       AS score,
  SUM(CASE WHEN is_fraud = 1 THEN 1 ELSE 0 END)                                          AS fraud,
  SUM(CASE WHEN is_fraud = 0 THEN 1 ELSE 0 END)                                          AS valid
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_scored_transactions')
WHERE CAST(:refresh_tick AS INT) >= 0
GROUP BY LEAST(CAST(FLOOR(fraud_score * 10) AS INT), 9)
ORDER BY bucket_order

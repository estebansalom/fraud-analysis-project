-- Fraud count and rate by hour of day, to expose the night-time fraud pattern.
SELECT
  hour_of_day                                                  AS hour,
  SUM(fraud_count)                                             AS frauds,
  CAST(SUM(fraud_count) AS DOUBLE) / NULLIF(SUM(txn_count), 0) AS fraud_rate
FROM fe_bar.default.gold_fraud_summary
GROUP BY hour_of_day
ORDER BY hour_of_day

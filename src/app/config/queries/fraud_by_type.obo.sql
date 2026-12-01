-- Confirmed fraud by transaction type.
SELECT
  transaction_type,
  SUM(txn_count)                                               AS txns,
  SUM(fraud_count)                                             AS frauds,
  CAST(SUM(fraud_amount) AS DOUBLE)                            AS fraud_amount,
  CAST(SUM(fraud_count) AS DOUBLE) / NULLIF(SUM(txn_count), 0) AS fraud_rate
FROM fe_bar.default.gold_fraud_summary
GROUP BY transaction_type
ORDER BY frauds DESC

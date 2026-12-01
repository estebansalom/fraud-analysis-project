-- Headline fraud KPIs across the full history (gold_fraud_summary is pre-aggregated).
SELECT
  SUM(txn_count)                                                        AS total_txns,
  SUM(fraud_count)                                                      AS fraud_count,
  CAST(SUM(fraud_amount) AS DOUBLE)                                     AS fraud_amount,
  CAST(SUM(fraud_count) AS DOUBLE) / NULLIF(SUM(txn_count), 0)          AS fraud_rate,
  CAST(SUM(rule_alert_fraud_count) AS DOUBLE) / NULLIF(SUM(fraud_count), 0)   AS rule_detection_rate,
  CAST(SUM(legacy_flagged_fraud_count) AS DOUBLE) / NULLIF(SUM(fraud_count), 0) AS legacy_detection_rate
FROM fe_bar.default.gold_fraud_summary

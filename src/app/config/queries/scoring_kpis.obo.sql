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
  MAX(scored_at)                                                                AS last_scored_at
FROM fe_bar.default.gold_scored_transactions
WHERE CAST(:refresh_tick AS INT) >= 0

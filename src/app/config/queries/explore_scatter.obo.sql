-- Amount vs. model score sample, to see where high scores concentrate by amount.
SELECT
  CAST(amount AS DOUBLE)       AS amount,
  CAST(fraud_score AS DOUBLE)  AS fraud_score
FROM fe_bar.default.gold_scored_transactions
WHERE (:txn_type = '' OR transaction_type = :txn_type)
  AND amount > 0
  AND (
    :fraud_filter = 'all'
    OR (:fraud_filter = 'fraud' AND is_fraud = 1)
    OR (:fraud_filter = 'valid' AND is_fraud = 0)
  )
ORDER BY fraud_score DESC
LIMIT 600

-- Amount vs. model score sample, to see where high scores concentrate by amount.
SELECT
  CAST(amount AS DOUBLE)       AS amount,
  CAST(fraud_score AS DOUBLE)  AS fraud_score
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_scored_transactions')
WHERE (:txn_type = '' OR transaction_type = :txn_type)
  AND amount > 0
  AND (
    :fraud_filter = 'all'
    OR (:fraud_filter = 'fraud' AND is_fraud = 1)
    OR (:fraud_filter = 'valid' AND is_fraud = 0)
  )
ORDER BY fraud_score DESC
LIMIT 600

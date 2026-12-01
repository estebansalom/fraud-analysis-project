-- Explore scored transactions with filters for type, fraud status, amount and account.
SELECT
  transaction_id,
  transaction_type,
  CAST(amount AS DOUBLE)       AS amount,
  CAST(fraud_score AS DOUBLE)  AS fraud_score,
  predicted_fraud,
  is_fraud,
  orig_account_id,
  dest_account_id,
  hour_of_day
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_scored_transactions')
WHERE (:txn_type = '' OR transaction_type = :txn_type)
  AND (
    :fraud_filter = 'all'
    OR (:fraud_filter = 'fraud' AND is_fraud = 1)
    OR (:fraud_filter = 'valid' AND is_fraud = 0)
  )
  AND amount >= :min_amount
  AND (:account = '' OR orig_account_id = :account OR dest_account_id = :account)
ORDER BY fraud_score DESC, amount DESC
LIMIT 300

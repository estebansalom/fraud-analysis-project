-- Destination (receiving) accounts with fraud history or inbound fan-in — likely mule accounts.
SELECT
  dest_account_id,
  dest_account_type,
  inbound_txn_count,
  distinct_sender_count,
  CAST(inbound_amount AS DOUBLE)  AS inbound_amount,
  fraud_txn_count,
  CAST(fraud_amount AS DOUBLE)    AS fraud_amount,
  CAST(fraud_rate AS DOUBLE)      AS fraud_rate,
  has_fraud_history
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_destination_account_risk')
WHERE fraud_txn_count > 0 OR has_fraud_history = TRUE
ORDER BY fraud_amount DESC, fraud_txn_count DESC
LIMIT 150

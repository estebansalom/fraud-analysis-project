-- Rule-engine investigation queue: HIGH / CRITICAL transactions with triggered rules and dest history.
SELECT
  transaction_id,
  risk_level,
  risk_score,
  transaction_type,
  CAST(amount AS DOUBLE)                 AS amount,
  orig_account_id,
  dest_account_id,
  CONCAT_WS(', ', triggered_rules)       AS rules,
  dest_fraud_txn_count,
  dest_has_fraud_history,
  is_fraud,
  is_flagged_fraud
-- :catalog / :schema come from the app's FRAUD_CATALOG / FRAUD_SCHEMA (set by the bundle); the
-- sample values are only used by type generation.
-- @param catalog STRING = fe_bar
-- @param schema STRING = financial_fraud_detection_dataset
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_suspicious_transactions')
WHERE (:risk = '' OR risk_level = :risk)
  AND (:txn_type = '' OR transaction_type = :txn_type)
ORDER BY risk_score DESC, amount DESC
LIMIT 250

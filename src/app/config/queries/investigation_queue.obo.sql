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
FROM fe_bar.default.gold_suspicious_transactions
WHERE (:risk = '' OR risk_level = :risk)
  AND (:txn_type = '' OR transaction_type = :txn_type)
ORDER BY risk_score DESC, amount DESC
LIMIT 250

-- UDFs referenced by the ABAC policies in 04_abac_policies.sql. They hold only the masking / filtering
-- logic; who they apply to is decided by each policy's TO / EXCEPT clauses.

-- Pseudonymize an account id: keeps the C/M account-type prefix and a stable 16-char SHA-256 digest,
-- so analysts can still count distinct accounts and join tables on the masked value.
CREATE OR REPLACE FUNCTION `{{catalog}}`.`{{schema}}`.fraud_mask_account_id(account_id STRING)
  RETURNS STRING
  COMMENT 'ABAC column mask: pseudonymizes fraud account ids (prefix + SHA-256 digest)'
  RETURN CASE
    WHEN account_id IS NULL THEN NULL
    ELSE concat(left(account_id, 1), '_', substr(sha2(account_id, 256), 1, 16))
  END;

-- Hide balances (and balance-derived values) entirely.
CREATE OR REPLACE FUNCTION `{{catalog}}`.`{{schema}}`.fraud_mask_balance(balance DECIMAL(38, 4))
  RETURNS DECIMAL(38, 4)
  COMMENT 'ABAC column mask: hides fraud account balances (returns NULL)'
  RETURN CAST(NULL AS DECIMAL(38, 4));

-- Investigator scope: only the high-risk transfer types the fraud model scores.
CREATE OR REPLACE FUNCTION `{{catalog}}`.`{{schema}}`.fraud_filter_high_risk_types(transaction_type STRING)
  RETURNS BOOLEAN
  COMMENT 'ABAC row filter: keeps TRANSFER and CASH_OUT transactions only'
  RETURN transaction_type IN ('TRANSFER', 'CASH_OUT');

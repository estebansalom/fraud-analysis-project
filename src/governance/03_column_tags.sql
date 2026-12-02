-- Classify the pipeline tables' columns with the governed tags. The schema-level policies in
-- 04_abac_policies.sql pick columns by these tags, so a new table is protected as soon as its columns are tagged.
-- Re-runnable: SET TAG overwrites. A statement on a table that doesn't exist yet (gold_scored_transactions
-- before a model is trained) is skipped with a warning; re-run the job once the table exists.

-- bronze_transactions (raw Kaggle column names)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.nameOrig fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.nameDest fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.oldbalanceOrg fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.newbalanceOrig fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.oldbalanceDest fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.bronze_transactions.newbalanceDest fraud_pii = balance;

-- silver_transactions
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.orig_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.dest_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.orig_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.orig_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.orig_balance_error fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.dest_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.dest_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transactions.dest_balance_error fraud_pii = balance;

-- silver_transaction_features (row-level features; feeds gold_fraud_features, gold_fraud_summary and
-- gold_suspicious_transactions, so no row scope. amount_to_orig_balance_ratio reveals the balance given the amount)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.orig_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.dest_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.orig_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.orig_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.orig_balance_error fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.dest_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.dest_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.dest_balance_error fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_transaction_features.amount_to_orig_balance_ratio fraud_pii = balance;

-- silver_dest_history (per-destination history; feeds gold_scored_transactions, so no row scope.
-- dest_prior_amount is a sum of inbound amounts, not a balance, like gold_destination_account_risk.inbound_amount)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.silver_dest_history.dest_account_id fraud_pii = account_id;

-- gold_fraud_features (amount_to_orig_balance_ratio reveals the balance given the amount)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.orig_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.dest_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.orig_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.orig_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.orig_balance_error fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.dest_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.dest_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.dest_balance_error fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_features.amount_to_orig_balance_ratio fraud_pii = balance;

-- gold_destination_account_risk
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_destination_account_risk.dest_account_id fraud_pii = account_id;

-- gold_suspicious_transactions (leaf table: row scope applies)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_suspicious_transactions.orig_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_suspicious_transactions.dest_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_suspicious_transactions.transaction_type fraud_row_scope = transaction_type;

-- gold_fraud_summary (leaf table: row scope applies)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_fraud_summary.transaction_type fraud_row_scope = transaction_type;

-- gold_scored_transactions (leaf table: row scope applies; exists once a model has the scoring alias)
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.orig_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.dest_account_id fraud_pii = account_id;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.orig_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.orig_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.dest_balance_before fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.dest_balance_after fraud_pii = balance;
SET TAG ON COLUMN `{{catalog}}`.`{{schema}}`.gold_scored_transactions.transaction_type fraud_row_scope = transaction_type;

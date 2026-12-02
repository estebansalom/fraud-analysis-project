-- Schema-level ABAC policies: they apply to every table in the schema whose columns carry the governed tags.
-- Exempt in every policy: the engineers group and the pipeline/jobs run-as identity, so pipeline refreshes,
-- model training and the stream simulation read and persist unmasked, unfiltered data.

-- Account ids: pseudonymized for everyone except engineers and investigators (fail-safe default:
-- a user outside the three role groups also gets masked values).
CREATE OR REPLACE POLICY fraud_mask_account_ids
ON SCHEMA `{{catalog}}`.`{{schema}}`
COMMENT 'Pseudonymize fraud account ids for everyone except engineers, investigators and the pipeline run-as identity'
COLUMN MASK `{{catalog}}`.`{{schema}}`.fraud_mask_account_id
TO `account users`
EXCEPT `{{engineers_group}}`, `{{investigators_group}}`, `{{pipeline_run_as}}`
FOR TABLES
MATCH COLUMNS has_tag_value('fraud_pii', 'account_id') AS account_id
ON COLUMN account_id;

-- Balances: hidden for everyone except engineers and investigators.
CREATE OR REPLACE POLICY fraud_mask_balances
ON SCHEMA `{{catalog}}`.`{{schema}}`
COMMENT 'Hide fraud account balances for everyone except engineers, investigators and the pipeline run-as identity'
COLUMN MASK `{{catalog}}`.`{{schema}}`.fraud_mask_balance
TO `account users`
EXCEPT `{{engineers_group}}`, `{{investigators_group}}`, `{{pipeline_run_as}}`
FOR TABLES
MATCH COLUMNS has_tag_value('fraud_pii', 'balance') AS balance
ON COLUMN balance;

-- Investigators: only TRANSFER / CASH_OUT rows. Only leaf tables (no downstream pipeline readers) are
-- tagged with fraud_row_scope, because a row filter on a pipeline source forces full recomputes downstream.
CREATE OR REPLACE POLICY fraud_investigator_row_scope
ON SCHEMA `{{catalog}}`.`{{schema}}`
COMMENT 'Limit investigators to the high-risk TRANSFER / CASH_OUT transactions'
ROW FILTER `{{catalog}}`.`{{schema}}`.fraud_filter_high_risk_types
TO `{{investigators_group}}`
EXCEPT `{{engineers_group}}`, `{{pipeline_run_as}}`
FOR TABLES
MATCH COLUMNS has_tag_value('fraud_row_scope', 'transaction_type') AS transaction_type
USING COLUMNS (transaction_type);

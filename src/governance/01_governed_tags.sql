-- Governed tags used by the fraud ABAC policies (account-level objects, shared by all targets).
-- CREATE GOVERNED TAG has no IF NOT EXISTS: apply_governance.py ignores ALREADY_EXISTS on
-- CREATE statements, and the ALTER statements that follow bring an existing tag to the expected values.
--
-- fraud_pii       column tag: account_id = customer/merchant account identifiers (masked for analysts)
--                             balance    = account balances and balance-derived values (hidden for analysts)
-- fraud_row_scope column tag: transaction_type = column the investigator row filter evaluates

CREATE GOVERNED TAG fraud_pii
  DESCRIPTION 'Fraud project PII class of a column: account_id (pseudonymized for analysts) or balance (hidden for analysts)'
  VALUES ('account_id', 'balance');

ALTER GOVERNED TAG fraud_pii SET VALUES ('account_id', 'balance');

CREATE GOVERNED TAG fraud_row_scope
  DESCRIPTION 'Fraud project row-scope column: transaction_type limits investigators to TRANSFER / CASH_OUT rows'
  VALUES ('transaction_type');

ALTER GOVERNED TAG fraud_row_scope SET VALUES ('transaction_type');

-- Object privileges per role (what each group can reach). The ABAC policies then decide which
-- rows and column values each group sees inside those objects. GRANT is idempotent.
--
-- engineers     : everything in the schema (tables, volume, model, functions) incl. create/modify
-- investigators : investigation tables + model execution; no bronze/silver, no feature table, no volume
-- analysts      : gold tables only (read), no model, no volume

GRANT USE CATALOG ON CATALOG `{{catalog}}` TO `{{engineers_group}}`;
GRANT USE CATALOG ON CATALOG `{{catalog}}` TO `{{investigators_group}}`;
GRANT USE CATALOG ON CATALOG `{{catalog}}` TO `{{analysts_group}}`;

-- Engineers
GRANT ALL PRIVILEGES ON SCHEMA `{{catalog}}`.`{{schema}}` TO `{{engineers_group}}`;

-- Investigators. gold_fraud_features is excluded: it feeds other pipeline tables, so it can't carry the
-- TRANSFER / CASH_OUT row filter without forcing downstream full recomputes.
GRANT USE SCHEMA ON SCHEMA `{{catalog}}`.`{{schema}}` TO `{{investigators_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_suspicious_transactions TO `{{investigators_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_scored_transactions TO `{{investigators_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_destination_account_risk TO `{{investigators_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_fraud_summary TO `{{investigators_group}}`;
GRANT EXECUTE ON MODEL `{{catalog}}`.`{{schema}}`.fraud_detection_model TO `{{investigators_group}}`;

-- Analysts (account ids pseudonymized, balances hidden by the policies)
GRANT USE SCHEMA ON SCHEMA `{{catalog}}`.`{{schema}}` TO `{{analysts_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_fraud_summary TO `{{analysts_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_destination_account_risk TO `{{analysts_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_suspicious_transactions TO `{{analysts_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_scored_transactions TO `{{analysts_group}}`;
GRANT SELECT ON TABLE `{{catalog}}`.`{{schema}}`.gold_fraud_features TO `{{analysts_group}}`;

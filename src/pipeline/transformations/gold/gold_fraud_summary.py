from pyspark import pipelines as dp
from pyspark.sql import functions as F


@dp.materialized_view(
    name="gold_fraud_summary",
    comment="Fraud KPIs by day, hour and transaction type: volumes, fraud counts/amounts, fraud rate and how many frauds the legacy isFlaggedFraud rule and the new risk_level rules catch.",
)
def gold_fraud_summary():
    # Every column used here is row-level, so it reads the append-only silver_transaction_features
    # (incremental aggregate over new rows) instead of gold_fraud_features (recomputed join).
    f = spark.read.table("silver_transaction_features")
    fraud = F.col("is_fraud") == 1
    alerted = F.col("risk_level").isin("HIGH", "CRITICAL")
    return (
        f.groupBy("event_day", "hour_of_day", "transaction_type")
        .agg(
            F.count("*").alias("txn_count"),
            F.sum("amount").alias("total_amount"),
            F.sum("is_fraud").alias("fraud_count"),
            F.sum(F.when(fraud, F.col("amount")).otherwise(F.lit(0))).alias("fraud_amount"),
            F.sum("is_flagged_fraud").alias("legacy_flagged_count"),
            F.sum(F.when(fraud & (F.col("is_flagged_fraud") == 1), 1).otherwise(0)).alias("legacy_flagged_fraud_count"),
            F.sum(F.when(alerted, 1).otherwise(0)).alias("rule_alert_count"),
            F.sum(F.when(fraud & alerted, 1).otherwise(0)).alias("rule_alert_fraud_count"),
        )
        .withColumn("fraud_rate", F.round(F.col("fraud_count") / F.col("txn_count"), 6))
    )

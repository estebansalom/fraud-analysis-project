from pyspark import pipelines as dp
from pyspark.sql import functions as F


@dp.materialized_view(
    name="gold_destination_account_risk",
    comment="Risk profile per destination (receiving) account: inbound volume, fan-in from distinct senders, share of high-risk transfer types and confirmed fraud history. Use to spot mule accounts.",
)
def gold_destination_account_risk():
    s = spark.read.table("silver_transactions")
    high_risk = F.col("transaction_type").isin("TRANSFER", "CASH_OUT")
    return (
        s.groupBy("dest_account_id", "dest_account_type")
        .agg(
            F.count("*").alias("inbound_txn_count"),
            F.countDistinct("orig_account_id").alias("distinct_sender_count"),
            F.sum("amount").alias("inbound_amount"),
            F.max("amount").alias("max_inbound_amount"),
            F.sum(F.when(high_risk, 1).otherwise(0)).alias("high_risk_type_txn_count"),
            F.sum("is_fraud").alias("fraud_txn_count"),
            F.sum(F.when(F.col("is_fraud") == 1, F.col("amount")).otherwise(F.lit(0))).alias("fraud_amount"),
            F.min("step").alias("first_step"),
            F.max("step").alias("last_step"),
        )
        .withColumn("fraud_rate", F.round(F.col("fraud_txn_count") / F.col("inbound_txn_count"), 4))
        .withColumn("has_fraud_history", F.col("fraud_txn_count") > 0)
    )

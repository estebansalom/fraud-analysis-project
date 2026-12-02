from pyspark import pipelines as dp
from pyspark.sql import functions as F


@dp.materialized_view(
    name="gold_suspicious_transactions",
    comment="Investigation queue: transactions scored HIGH or CRITICAL by the rule engine, enriched with the destination account's fraud history and the list of triggered rules.",
)
def gold_suspicious_transactions():
    # Row-level risk comes from the incremental silver_transaction_features (no dependency on the
    # gold_fraud_features join)
    f = spark.read.table("silver_transaction_features").where("risk_level IN ('HIGH', 'CRITICAL')")
    d = spark.read.table("gold_destination_account_risk").select(
        "dest_account_id",
        F.col("fraud_txn_count").alias("dest_fraud_txn_count"),
        F.col("has_fraud_history").alias("dest_has_fraud_history"),
    )
    triggered = F.array_compact(
        F.array(
            F.when(F.col("is_orig_account_emptied"), F.lit("ORIG_ACCOUNT_EMPTIED")),
            F.when(F.col("is_orig_balance_consistent"), F.lit("EXACT_BALANCE_DRAIN")),
            F.when(F.col("is_dest_balance_unchanged"), F.lit("DEST_BALANCE_UNCHANGED")),
            F.when(F.col("is_night_transaction"), F.lit("NIGHT_TRANSACTION")),
            F.when(F.col("is_large_amount"), F.lit("LARGE_AMOUNT")),
        )
    )
    return (
        f.join(d, "dest_account_id", "left")
        .withColumn("triggered_rules", triggered)
        .select(
            "transaction_id", "step", "event_day", "hour_of_day", "transaction_type", "amount",
            "orig_account_id", "dest_account_id", "risk_score", "risk_level", "triggered_rules",
            "dest_fraud_txn_count", "dest_has_fraud_history", "is_flagged_fraud", "is_fraud",
        )
    )

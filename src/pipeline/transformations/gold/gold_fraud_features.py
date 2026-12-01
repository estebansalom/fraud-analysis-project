from pyspark import pipelines as dp
from pyspark.sql import functions as F


@dp.materialized_view(
    name="gold_fraud_features",
    comment=(
        "Transaction-level fraud feature table for model training/scoring and rule-based detection. "
        "Includes behavioural flags, destination-account context (label-free, to avoid leakage), "
        "a 0-100 rule-based risk_score / risk_level, and the ground-truth label is_fraud."
    ),
    cluster_by=["risk_level", "transaction_type"],
)
def gold_fraud_features():
    s = spark.read.table("silver_transactions")

    # Label-free destination context (no fraud counts -> safe as model features)
    dest_ctx = s.groupBy("dest_account_id").agg(
        F.count("*").alias("dest_inbound_txn_count"),
        F.countDistinct("orig_account_id").alias("dest_distinct_sender_count"),
    )

    is_high_risk_type = F.col("transaction_type").isin("TRANSFER", "CASH_OUT")
    orig_emptied = (F.col("orig_balance_before") > 0) & (F.col("orig_balance_after") == 0)
    orig_consistent = F.abs(F.col("orig_balance_error")) <= F.lit(0.01)
    dest_unchanged = (
        (F.col("dest_account_type") == "C")
        & (F.col("amount") > 0)
        & (F.col("dest_balance_before") == 0)
        & (F.col("dest_balance_after") == 0)
    )
    night = F.col("hour_of_day") < 6

    df = (
        s.join(dest_ctx, "dest_account_id", "left")
        .withColumn("is_high_risk_type", is_high_risk_type)
        .withColumn("is_orig_account_emptied", orig_emptied)
        .withColumn("is_orig_balance_consistent", orig_consistent)
        .withColumn("is_dest_balance_unchanged", dest_unchanged)
        .withColumn("is_night_transaction", night)
        .withColumn("is_large_amount", F.col("amount") > 200000)
        .withColumn(
            "amount_to_orig_balance_ratio",
            F.when(F.col("orig_balance_before") > 0,
                   F.round(F.col("amount") / F.col("orig_balance_before"), 4)),
        )
    )

    # Rule-based score: fraud in this dataset only occurs in TRANSFER / CASH_OUT
    score = F.when(
        is_high_risk_type,
        F.lit(10)
        + F.when(orig_emptied, 25).otherwise(0)
        + F.when(orig_consistent, 30).otherwise(0)
        + F.when(dest_unchanged, 25).otherwise(0)
        + F.when(night, 10).otherwise(0),
    ).otherwise(F.lit(0))

    return (
        df.withColumn("risk_score", score.cast("int"))
        .withColumn(
            "risk_level",
            F.when(F.col("risk_score") >= 75, "CRITICAL")
            .when(F.col("risk_score") >= 50, "HIGH")
            .when(F.col("risk_score") >= 30, "MEDIUM")
            .otherwise("LOW"),
        )
        .select(
            "transaction_id", "step", "event_day", "hour_of_day", "transaction_type", "amount",
            "orig_account_id", "orig_balance_before", "orig_balance_after", "orig_balance_error",
            "dest_account_id", "dest_account_type", "dest_balance_before", "dest_balance_after",
            "dest_balance_error", "dest_inbound_txn_count", "dest_distinct_sender_count",
            "amount_to_orig_balance_ratio", "is_high_risk_type", "is_orig_account_emptied",
            "is_orig_balance_consistent", "is_dest_balance_unchanged", "is_night_transaction",
            "is_large_amount", "risk_score", "risk_level", "is_flagged_fraud", "is_fraud",
            "source_system",
        )
    )

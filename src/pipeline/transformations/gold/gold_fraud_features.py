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
    # Row-level features are computed incrementally upstream (silver_transaction_features); the
    # destination context comes from gold_destination_account_risk (one row per destination account),
    # so this view is a single left join instead of an aggregate + join over the whole history.
    f = spark.read.table("silver_transaction_features")
    # Label-free destination context (no fraud counts -> safe as model features)
    dest_ctx = spark.read.table("gold_destination_account_risk").select(
        "dest_account_id",
        F.col("inbound_txn_count").alias("dest_inbound_txn_count"),
        F.col("distinct_sender_count").alias("dest_distinct_sender_count"),
    )
    return f.join(dest_ctx, "dest_account_id", "left").select(
        "transaction_id", "step", "event_day", "hour_of_day", "transaction_type", "amount",
        "orig_account_id", "orig_balance_before", "orig_balance_after", "orig_balance_error",
        "dest_account_id", "dest_account_type", "dest_balance_before", "dest_balance_after",
        "dest_balance_error", "dest_inbound_txn_count", "dest_distinct_sender_count",
        "amount_to_orig_balance_ratio", "is_high_risk_type", "is_orig_account_emptied",
        "is_orig_balance_consistent", "is_dest_balance_unchanged", "is_night_transaction",
        "is_large_amount", "risk_score", "risk_level", "is_flagged_fraud", "is_fraud",
        "source_system",
    )

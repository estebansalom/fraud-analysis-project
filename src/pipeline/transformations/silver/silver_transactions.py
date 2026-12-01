from pyspark import pipelines as dp
from pyspark.sql import functions as F

VALID_TYPES = "('PAYMENT', 'TRANSFER', 'CASH_OUT', 'DEBIT', 'CASH_IN')"


@dp.table(
    name="silver_transactions",
    comment="Cleaned, typed and validated transactions with snake_case columns, time attributes (1 step = 1 hour) and balance-reconciliation errors.",
    cluster_by=["transaction_type", "step"],
)
@dp.expect_all_or_drop(
    {
        "valid_step": "step IS NOT NULL AND step > 0",
        "valid_amount": "amount IS NOT NULL AND amount >= 0",
        "valid_transaction_type": f"transaction_type IN {VALID_TYPES}",
        "valid_orig_account": "orig_account_id IS NOT NULL",
        "valid_dest_account": "dest_account_id IS NOT NULL",
        "valid_fraud_label": "is_fraud IN (0, 1)",
    }
)
@dp.expect("no_rescued_data", "_rescued_data IS NULL")
@dp.expect("non_negative_balances", "orig_balance_before >= 0 AND dest_balance_before >= 0")
def silver_transactions():
    b = spark.readStream.table("bronze_transactions")
    amount = F.col("amount").cast("decimal(18,2)")
    orig_before = F.col("oldbalanceOrg").cast("decimal(18,2)")
    orig_after = F.col("newbalanceOrig").cast("decimal(18,2)")
    dest_before = F.col("oldbalanceDest").cast("decimal(18,2)")
    dest_after = F.col("newbalanceDest").cast("decimal(18,2)")
    return b.select(
        # Deterministic surrogate key (source has no transaction id)
        F.sha2(
            F.concat_ws(
                "||", "step", "type", "amount", "nameOrig", "oldbalanceOrg", "newbalanceOrig",
                "nameDest", "oldbalanceDest", "newbalanceDest",
            ),
            256,
        ).alias("transaction_id"),
        F.col("step"),
        (F.floor((F.col("step") - 1) / 24) + 1).cast("int").alias("event_day"),
        ((F.col("step") - 1) % 24).cast("int").alias("hour_of_day"),
        F.upper(F.trim(F.col("type"))).alias("transaction_type"),
        amount.alias("amount"),
        F.trim(F.col("nameOrig")).alias("orig_account_id"),
        F.substring(F.trim(F.col("nameOrig")), 1, 1).alias("orig_account_type"),
        orig_before.alias("orig_balance_before"),
        orig_after.alias("orig_balance_after"),
        F.trim(F.col("nameDest")).alias("dest_account_id"),
        # C = customer, M = merchant (merchant balances are not tracked in the source)
        F.substring(F.trim(F.col("nameDest")), 1, 1).alias("dest_account_type"),
        dest_before.alias("dest_balance_before"),
        dest_after.alias("dest_balance_after"),
        # Reconciliation errors: 0 means balances move exactly by the transaction amount
        (orig_after + amount - orig_before).alias("orig_balance_error"),
        (dest_before + amount - dest_after).alias("dest_balance_error"),
        F.col("isFraud").alias("is_fraud"),
        F.col("isFlaggedFraud").alias("is_flagged_fraud"),
        F.col("_source_system").alias("source_system"),  # kaggle_historical | stream_simulation
        F.col("_rescued_data"),
        F.col("_source_file"),
        F.col("_ingested_at"),
    )

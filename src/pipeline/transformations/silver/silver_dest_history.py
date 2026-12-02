from pyspark import pipelines as dp
from pyspark.sql import functions as F


@dp.materialized_view(
    name="silver_dest_history",
    comment=(
        "Per destination account activity in the Kaggle history only (source_system = 'kaggle_historical'). "
        "The history is loaded once, so this view is unchanged by simulated transactions and refreshes as a "
        "no-op / incremental aggregate. Used by gold_scored_transactions (prior activity features) and by the "
        "stream simulation (pool of existing customer accounts)."
    ),
)
def silver_dest_history():
    return (
        spark.read.table("silver_transactions")
        .where("source_system = 'kaggle_historical'")
        .groupBy("dest_account_id", "dest_account_type")
        .agg(
            F.count(F.lit(1)).alias("dest_prior_txn_count"),
            F.sum("amount").cast("double").alias("dest_prior_amount"),
        )
    )

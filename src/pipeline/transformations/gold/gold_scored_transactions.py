import mlflow
from mlflow import MlflowClient
from pyspark import pipelines as dp
from pyspark.sql import functions as F

THRESHOLD = 0.5  # fraud_score cutoff for predicted_fraud


def _resolve_model_uri():
    """Bundle-managed model at its alias if it exists, else the optional fallback model URI, else None."""
    name = spark.conf.get("fraud.model_name", "")
    alias = spark.conf.get("fraud.model_alias", "champion")
    fallback = spark.conf.get("fraud.fallback_model_uri", "").strip() or None
    if name:
        try:
            version = MlflowClient(registry_uri="databricks-uc").get_model_version_by_alias(name, alias)
            return f"models:/{name}/{version.version}"
        except Exception as e:  # model or alias missing (training job not run yet)
            print(f"{name}@{alias} unavailable ({type(e).__name__}); fallback model: {fallback}")
    return fallback


# Pinned to a concrete version, recorded in model_uri on every scored row.
# None in a new environment until the fraud_model_training job has registered a model and set the alias.
MODEL_URI = _resolve_model_uri()


def _model_features(c):
    """Model inputs (names and types must match the registered model's signature)."""
    amt, ob, oa = c("amount"), c("orig_balance_before"), c("orig_balance_after")
    db, da = c("dest_balance_before"), c("dest_balance_after")
    return F.struct(
        amt.cast("double").alias("amount"),
        ob.cast("double").alias("orig_balance_before"),
        oa.cast("double").alias("orig_balance_after"),
        c("orig_balance_error").cast("double").alias("orig_balance_error"),
        db.cast("double").alias("dest_balance_before"),
        da.cast("double").alias("dest_balance_after"),
        c("dest_balance_error").cast("double").alias("dest_balance_error"),
        F.when(ob > 0, F.round(amt / ob, 4)).cast("double").alias("amount_to_orig_balance_ratio"),
        c("hour_of_day").cast("double").alias("hour_of_day"),
        c("dest_prior_txn_count").cast("double").alias("dest_prior_txn_count"),
        c("dest_prior_amount").cast("double").alias("dest_prior_amount"),
        ((ob > 0) & (oa == 0)).cast("int").alias("is_orig_account_emptied"),
        (F.abs(c("orig_balance_error")) <= 0.01).cast("int").alias("is_orig_balance_consistent"),
        ((c("dest_account_type") == "C") & (amt > 0) & (db == 0) & (da == 0)).cast("int").alias("is_dest_balance_unchanged"),
        (c("hour_of_day") < 6).cast("int").alias("is_night_transaction"),
        (amt > 200000).cast("int").alias("is_large_amount"),
        c("transaction_type").alias("transaction_type"),
    )


def gold_scored_transactions():
    mlflow.set_registry_uri("databricks-uc")
    predict = mlflow.pyfunc.spark_udf(spark, MODEL_URI, result_type="array<double>", env_manager="local")

    # Destination context known before the simulation (static side of a stream-static join)
    dest_history = (
        spark.read.table("silver_transactions")
        .where("source_system = 'kaggle_historical'")
        .groupBy("dest_account_id")
        .agg(F.count(F.lit(1)).alias("dest_prior_txn_count"),
             F.sum("amount").cast("double").alias("dest_prior_amount"))
    )

    new_txns = (
        spark.readStream.table("silver_transactions")
        .where("source_system = 'stream_simulation'")
        .join(dest_history, "dest_account_id", "left")
        .fillna(0, subset=["dest_prior_txn_count", "dest_prior_amount"])
    )

    # The model was trained on TRANSFER / CASH_OUT only (the only types with fraud); others score 0
    score = F.when(
        F.col("transaction_type").isin("TRANSFER", "CASH_OUT"),
        predict(_model_features(F.col))[1],
    ).otherwise(F.lit(0.0))

    return (
        new_txns.withColumn("fraud_score", score)
        .select(
            "transaction_id", "step", "event_day", "hour_of_day", "transaction_type", "amount",
            "orig_account_id", "orig_balance_before", "orig_balance_after",
            "dest_account_id", "dest_account_type", "dest_balance_before", "dest_balance_after",
            "dest_prior_txn_count",
            F.round("fraud_score", 6).alias("fraud_score"),
            (F.col("fraud_score") >= THRESHOLD).cast("int").alias("predicted_fraud"),
            F.col("is_fraud"),
            F.lit(MODEL_URI).alias("model_uri"),
            F.col("_source_file").alias("source_file"),
            F.current_timestamp().alias("scored_at"),
        )
    )


# Only define the scoring table once a model exists, so the initial data load works in a new
# environment before any model is trained. When it is first defined, the stream starts from the
# beginning of silver_transactions, so simulated transactions that arrived earlier are still scored.
if MODEL_URI:
    dp.table(
        name="gold_scored_transactions",
        comment=(
            "Simulated transactions scored incrementally by the registered fraud model "
            f"({MODEL_URI}). fraud_score = model probability of fraud; predicted_fraud uses a {THRESHOLD} cutoff. "
            "is_fraud is the simulator's ground truth, kept for evaluation only."
        ),
    )(gold_scored_transactions)
else:
    print("No fraud model available yet: skipping gold_scored_transactions (run the fraud_model_training job)")

from pyspark import pipelines as dp
from pyspark.sql import functions as F

import os

# One data volume, set by the bundle (resources/fraud_detection.pipeline.yml): /Volumes/<catalog>/<schema>/<volume>
VOLUME_PATH = spark.conf.get("fraud.volume_path").rstrip("/")
# Historical PaySim CSV extracted from archive.zip (Auto Loader cannot read .zip archives directly)
HISTORICAL_PATH = f"{VOLUME_PATH}/historical/"
# Micro-batches written by the fraud_stream_simulation notebook
SIMULATION_PATH = f"{VOLUME_PATH}/simulated/"
# Auto Loader needs the folder to exist; the first pipeline run happens before any simulation
os.makedirs(SIMULATION_PATH, exist_ok=True)

RAW_SCHEMA = (
    "step INT, type STRING, amount DOUBLE, nameOrig STRING, oldbalanceOrg DOUBLE, newbalanceOrig DOUBLE, "
    "nameDest STRING, oldbalanceDest DOUBLE, newbalanceDest DOUBLE, isFraud INT, isFlaggedFraud INT"
)

dp.create_streaming_table(
    name="bronze_transactions",
    comment=(
        "Raw mobile-money transactions: the Kaggle PaySim history (loaded once) plus simulated "
        "transactions streamed from the simulated/ folder. One row per source CSV record plus ingestion metadata."
    ),
)


def _with_metadata(df, source_system):
    return df.select(
        "*",
        F.col("_metadata.file_path").alias("_source_file"),
        F.col("_metadata.file_modification_time").alias("_file_modified_at"),
        F.current_timestamp().alias("_ingested_at"),
        F.lit(source_system).alias("_source_system"),
    )


@dp.append_flow(
    target="bronze_transactions",
    name="bronze_historical_once",
    once=True,
    comment="One-time load of the Kaggle PaySim history; only re-runs on a full refresh.",
)
def bronze_historical_once():
    return _with_metadata(
        spark.read.format("csv")
        .option("header", "true")
        .option("rescuedDataColumn", "_rescued_data")
        .option("pathGlobFilter", "*.csv")
        .schema(RAW_SCHEMA)
        .load(HISTORICAL_PATH),
        "kaggle_historical",
    )


@dp.append_flow(
    target="bronze_transactions",
    name="bronze_simulated_stream",
    comment="Incremental Auto Loader ingestion of simulated transaction micro-batches.",
)
def bronze_simulated_stream():
    return _with_metadata(
        spark.readStream.format("cloudFiles")
        .option("cloudFiles.format", "csv")
        .option("header", "true")
        .option("rescuedDataColumn", "_rescued_data")
        .option("pathGlobFilter", "*.csv")
        .schema(RAW_SCHEMA)
        .load(SIMULATION_PATH),
        "stream_simulation",
    )

# Databricks notebook source
# DBTITLE 1,Title
# MAGIC %md
# MAGIC # Fraud Stream Simulation
# MAGIC
# MAGIC Generates 220 synthetic PaySim-style transactions (a mix of legitimate and fraudulent) and lands them as time-ordered CSV micro-batches in the `simulated/` folder of the data volume (`/Volumes/<catalog>/<schema>/<volume>/simulated`, from the job parameters). The Fraud_Detection_Pipeline ingests them (`bronze_simulated_stream` flow) and scores them with the configured fraud model in `gold_scored_transactions`. The ground-truth `isFraud` label is kept only to evaluate the scores; the model never sees it.

# COMMAND ----------

# DBTITLE 1,Configuration
import uuid

N_TRANSACTIONS = 220
FRAUD_RATE = 0.03          # ~7 fraudulent transactions, the rest legitimate
NUM_BATCHES = 4            # micro-batches landed one after another (~55 rows each)
START_STEP = 745           # first hour after the historical data (steps 1-743); step 745 = hour 0

# Supplied as job parameters by the bundle (resources/fraud_stream_simulation.job.yml)
dbutils.widgets.text("catalog", "fe_bar")
dbutils.widgets.text("schema", "financial_fraud_detection_dataset")
dbutils.widgets.text("volume", "kaggle_dataset")
CATALOG = dbutils.widgets.get("catalog")
SCHEMA = dbutils.widgets.get("schema")
VOLUME = dbutils.widgets.get("volume")

HISTORY_TABLE = f"`{CATALOG}`.`{SCHEMA}`.silver_transactions"
# Per-destination summary of the history (pipeline view silver_dest_history); much smaller to scan
DEST_HISTORY_TABLE = f"`{CATALOG}`.`{SCHEMA}`.silver_dest_history"

# simulated/ folder of the data volume (historical/ holds the Kaggle CSV), read by the pipeline's
# bronze_simulated_stream flow
LANDING = f"/Volumes/{CATALOG}/{SCHEMA}/{VOLUME}/simulated"
RUN_ID = uuid.uuid4().hex[:8]
SEED = int(RUN_ID, 16)     # new random data on every (scheduled) run; set a fixed int to reproduce a run

dbutils.fs.mkdirs(LANDING)
print(f"run_id={RUN_ID} | landing={LANDING}")

# COMMAND ----------

# DBTITLE 1,Generate legitimate and fraudulent transactions
import numpy as np
import pandas as pd

rng = np.random.default_rng(SEED)

# Real customer accounts as destinations, so they carry prior history for the model.
# Read from the small per-destination history view; fall back to scanning silver if the pipeline
# has not created silver_dest_history yet (first run after upgrading the pipeline).
if spark.catalog.tableExists(DEST_HISTORY_TABLE):
    dest_source = spark.read.table(DEST_HISTORY_TABLE).where("dest_account_type = 'C'")
else:
    dest_source = (spark.read.table(HISTORY_TABLE)
                   .where("dest_account_type = 'C' AND source_system = 'kaggle_historical'")
                   .select("dest_account_id").distinct())
dest_pool = dest_source.select("dest_account_id").limit(1000).toPandas()["dest_account_id"].to_numpy()

def new_ids(prefix, n):
    return np.char.add(prefix, rng.integers(10**8, 2 * 10**9, n).astype(str))

def lognormal(median, sigma, n, cap=10_000_000):
    return np.clip(rng.lognormal(np.log(median), sigma, n), 1, cap).round(2)

# Hour-of-day profiles: legitimate traffic peaks in the daytime, fraud is spread more into the night
legit_hour_p = np.array([1, 1, 1, 1, 1, 2, 3, 5, 7, 9, 10, 10, 10, 10, 10, 10, 9, 9, 8, 7, 5, 4, 2, 1], float)
fraud_hour_p = np.ones(24)
fraud_hour_p[:6] = 3

# ---------- Legitimate ----------
n_fraud = int(round(N_TRANSACTIONS * FRAUD_RATE))
n_legit = N_TRANSACTIONS - n_fraud
types = rng.choice(["PAYMENT", "CASH_OUT", "CASH_IN", "TRANSFER", "DEBIT"], n_legit, p=[0.34, 0.35, 0.22, 0.08, 0.01])
medians = {"PAYMENT": 10_000, "CASH_OUT": 150_000, "CASH_IN": 150_000, "TRANSFER": 400_000, "DEBIT": 5_000}
amount = np.array([lognormal(medians[t], 0.9, 1)[0] for t in types])

# Like the source data, many sender balances are unrecorded (0) for legitimate traffic
orig_before = np.where(rng.random(n_legit) < 0.5, 0.0, (amount * rng.uniform(0.3, 6, n_legit)).round(2))
orig_after = np.where(types == "CASH_IN", orig_before + amount, np.maximum(orig_before - amount, 0)).round(2)

is_payment = types == "PAYMENT"
dest_ids = np.where(is_payment, new_ids("M", n_legit), rng.choice(dest_pool, n_legit))
dest_before = np.where(is_payment | (rng.random(n_legit) < 0.15), 0.0, lognormal(1_000_000, 1.2, n_legit, cap=50_000_000))
dest_after = np.where(is_payment, 0.0,
                      np.where(types == "CASH_IN", np.maximum(dest_before - amount, 0), dest_before + amount)).round(2)

legit = pd.DataFrame({
    "step": START_STEP + rng.choice(24, n_legit, p=legit_hour_p / legit_hour_p.sum()),
    "type": types, "amount": amount, "nameOrig": new_ids("C", n_legit),
    "oldbalanceOrg": orig_before, "newbalanceOrig": orig_after, "nameDest": dest_ids,
    "oldbalanceDest": dest_before, "newbalanceDest": dest_after, "isFraud": 0, "isFlaggedFraud": 0,
})

# ---------- Fraudulent: account takeover -> drain via TRANSFER to a mule, or CASH_OUT ----------
f_types = rng.choice(["TRANSFER", "CASH_OUT"], n_fraud)
f_amount = lognormal(1_300_000, 1.0, n_fraud)           # the full victim balance is taken
is_transfer = f_types == "TRANSFER"
f_dest = np.where(is_transfer, new_ids("C", n_fraud), rng.choice(dest_pool, n_fraud))
f_dest_before = np.where(is_transfer, 0.0, lognormal(800_000, 1.2, n_fraud, cap=50_000_000))
f_dest_after = np.where(is_transfer, 0.0, f_dest_before + f_amount).round(2)

fraud = pd.DataFrame({
    "step": START_STEP + rng.choice(24, n_fraud, p=fraud_hour_p / fraud_hour_p.sum()),
    "type": f_types, "amount": f_amount, "nameOrig": new_ids("C", n_fraud),
    "oldbalanceOrg": f_amount, "newbalanceOrig": 0.0, "nameDest": f_dest,
    "oldbalanceDest": f_dest_before, "newbalanceDest": f_dest_after, "isFraud": 1, "isFlaggedFraud": 0,
})

# Interleave and order by time so the stream mixes legitimate and fraudulent events
sim = (pd.concat([legit, fraud]).sample(frac=1, random_state=SEED)
       .sort_values("step", kind="stable").reset_index(drop=True))
batches = np.array_split(sim, NUM_BATCHES)

print(f"{len(sim):,} transactions | fraud={sim.isFraud.sum()} ({sim.isFraud.mean():.1%}) | legit={(sim.isFraud == 0).sum()}")
display(sim.groupby(["type", "isFraud"]).size().unstack(fill_value=0).reset_index())
display(pd.DataFrame({"batch": range(NUM_BATCHES), "rows": [len(b) for b in batches],
                      "fraud": [int(b.isFraud.sum()) for b in batches],
                      "steps": [f"{b.step.min()}-{b.step.max()}" for b in batches]}))

# COMMAND ----------

# DBTITLE 1,Land micro-batches in the pipeline's landing zone
# The pipeline only starts after this task, so files are landed back to back (no pacing needed)
for i, batch in enumerate(batches):
    file_name = f"txn_{RUN_ID}_batch_{i:02d}.csv"
    path = f"{LANDING}/{file_name}"
    tmp_path = f"{LANDING}/_tmp_{file_name}.tmp"       # write then rename so the pipeline never sees a partial file
    batch.to_csv(tmp_path, index=False)
    dbutils.fs.mv(tmp_path, path)
    print(f"batch {i:02d}: landed {len(batch)} rows ({int(batch.isFraud.sum())} fraud) -> {file_name}")

print(f"Run {RUN_ID}: {len(sim):,} transactions landed. Run the Fraud_Detection_Pipeline to ingest and score them.")
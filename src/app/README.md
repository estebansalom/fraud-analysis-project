# Fraud Analyst Console

A Databricks App (AppKit + React/TypeScript) for fraud operations: a fraud overview,
a real-time scoring console, transaction exploration with a Genie assistant, a manual
review queue, scored-transaction history, and mule-risk analysis.

**Enabled plugins**

- **server** — Express HTTP server + Vite dev mode
- **analytics** — SQL warehouse queries (`config/queries/*.obo.sql`), run **on behalf of
  the signed-in user**
- **genie** — natural-language assistant, run on behalf of the signed-in user
- **jobs** — triggers the scoring job, run as the **app's service principal**
- **lakebase** — Postgres for review verdicts, the review queue, and
  processed-transaction history. The database is **provisioned by the `fraud_detection`
  bundle** (`resources/fraud_lakebase.postgres.yml`) and attached to the app.

## Deployment model

The app is deployed as an **App Space / micro-app** via App Builder — it is **not** a
Databricks Asset Bundle resource. Its runtime config lives in `app.yaml` env plus one
attached `postgres` resource.

Its backing data platform (gold tables/pipeline, the Genie space, the scoring job, the
model, and the Lakebase database) is provisioned by the **`fraud_detection` bundle** at
the repo root (`databricks.yml` + `resources/*.yml`). So a full workspace bring-up is:
deploy the bundle, then deploy + wire the app.

## Deploying to a new workspace (repeatable checklist)

### 0. Provision the backing platform (the `fraud_detection` bundle)

The gold tables/pipeline, the Genie space, the scoring job, the model, and the Lakebase
project (`fraud-analyst-hub-<target>`) the app attaches to are created by the
`fraud_detection` bundle at the repo root. This is **not** a single `databricks bundle deploy`
— it is a two-deploy flow with job runs in between (deploy → run `fraud_model_training` → run
`fraud_stream_simulation` → deploy). Follow **Setting up a new environment** in the
[repo-root README](../../README.md) through Deploy 2 (which creates the Genie agent), then
return here. Print the IDs you'll need below with `./scripts/print-app-ids.sh` (run from the
bundle root).

### 1. Attach the bundle's Lakebase database to the app

```bash
APP_NAME=<your-app-name> \
LAKEBASE_PROJECT=projects/fraud-analyst-hub-dev \
./scripts/setup-workspace.sh --profile <cli-profile>
```

This attaches the bundle-provisioned Lakebase (branch `main`) to the app as the `postgres`
resource. Set `LAKEBASE_PROJECT` to match your bundle target. The review schema and tables
are created automatically on first boot (`server.ts` → `onPluginsReady`), so there's
nothing to migrate by hand.

### 2. Point the app at this workspace's resources

Edit the five per-workspace values in **`app.yaml`**:

| Env var | What it is | How to find it |
| --- | --- | --- |
| `DATABRICKS_WAREHOUSE_ID` | SQL warehouse for the analytics queries (OBO) | `databricks warehouses list` |
| `DATABRICKS_GENIE_SPACE_ID` | Genie space behind the assistant (OBO) | Genie UI / `databricks genie list-spaces` |
| `DATABRICKS_JOB_ID` | Scoring job for the Real-time page (service principal) | `databricks jobs list` |
| `FRAUD_CATALOG` | Catalog holding the gold tables | — |
| `FRAUD_SCHEMA` | Schema holding the gold tables | — |

`LAKEBASE_ENDPOINT` is **not** edited — it comes from the attached `postgres` resource.

### 3. Grant the access the app needs

- **App service principal** → `CAN_MANAGE_RUN` on the scoring job (jobs run as the SP).
- **Each analyst** who uses the app → `Can use` on the warehouse, `Can run` on the Genie
  space, and `SELECT` on `<FRAUD_CATALOG>.<FRAUD_SCHEMA>` (the analytics and assistant run
  on behalf of the signed-in user, so they respect that user's own permissions).

### 4. Publish

Publish through App Builder. On first boot the app creates its review schema/tables in
Lakebase and starts serving.

> **Build note:** app builds download npm packages through the workspace's package proxy.
> If a build fails with `ERR_PNPM_FETCH_403` / "No authorization header was set", that's a
> workspace package-proxy / network configuration issue (not this app). Ensure the Apps
> package proxy is provisioned and, under a restricted-egress network policy,
> `registry.npmjs.org` is allowlisted.

## Local development

```bash
cp .env.example .env     # fill in the values for a dev workspace
pnpm install
pnpm run dev
```

The analytics queries need a reachable SQL warehouse and `SELECT` on the gold tables for
your own identity. For Lakebase in local dev, set `LAKEBASE_ENDPOINT` (see `.env.example`).

## Code quality

```bash
pnpm run typecheck
pnpm run lint        # pnpm run lint:fix
pnpm run format      # pnpm run format:fix
pnpm run test
```

## Project structure

```
client/                     # React frontend
  src/pages/                # Overview, Live, Explore, Review, History, Mule
  src/components/           # GenieAssistant, shared UI bits
server/server.ts            # Express routes + Lakebase schema bootstrap
config/queries/*.obo.sql    # Analytics queries (run as the signed-in user)
scripts/setup-workspace.sh  # Per-workspace Lakebase provisioning + attach
app.yaml                    # App configuration (the 5 per-workspace values)
.env.example                # Local-dev environment template
```

## Tech stack

- **Backend**: Node.js, Express, AppKit
- **Frontend**: React, TypeScript, Vite, Tailwind CSS, React Router
- **Databricks**: SQL warehouse (analytics), Genie, Lakeflow Jobs, Lakebase Postgres

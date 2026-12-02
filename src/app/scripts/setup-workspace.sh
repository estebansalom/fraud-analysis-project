#!/usr/bin/env bash
#
# setup-workspace.sh — one-time, per-workspace setup for the Fraud Analyst Console.
#
# Attaches the bundle-provisioned Lakebase (Postgres) database to the App-Builder app
# so the review / queue / history features have somewhere to persist. The schema and
# tables are created automatically by the app on first boot (see server.ts
# onPluginsReady), so this script only has to bind the database to the app.
#
# OWNERSHIP: the Lakebase project is owned by the `fraud_detection` bundle
# (resources/fraud_lakebase.postgres.yml -> project `fraud-analyst-hub-<target>`).
# Deploy the bundle FIRST so the project exists, then run this script to attach it.
#
# The app's other resources (SQL warehouse, Genie space, job, catalog, schema) are not
# touched here — point the app at them by editing the five values in app.yaml. This
# script prints that checklist at the end.
#
# Usage:
#   APP_NAME=<app-name> \
#   LAKEBASE_PROJECT=projects/fraud-analyst-hub-<target> \
#   ./scripts/setup-workspace.sh [--profile <cli-profile>]
#
# Defaults: LAKEBASE_PROJECT=projects/fraud-analyst-hub-dev, branch `main` (matches the
# bundle's dev target). Override LAKEBASE_PROJECT / LAKEBASE_BRANCH for other targets.
#
# Requirements: databricks CLI authenticated to the target workspace, python3.
set -euo pipefail

PROFILE_ARGS=()
if [[ "${1:-}" == "--profile" && -n "${2:-}" ]]; then
  PROFILE_ARGS=(--profile "$2")
fi

APP_NAME="${APP_NAME:-${DATABRICKS_APP_NAME:-}}"
if [[ -z "$APP_NAME" ]]; then
  echo "ERROR: set APP_NAME=<your app name> (the Databricks App to configure)." >&2
  exit 1
fi

LAKEBASE_PROJECT="${LAKEBASE_PROJECT:-projects/fraud-analyst-hub-dev}"
LAKEBASE_BRANCH="${LAKEBASE_BRANCH:-$LAKEBASE_PROJECT/branches/main}"

db() { databricks "$@" "${PROFILE_ARGS[@]}"; }

echo "==> Target app:        $APP_NAME"
echo "==> Lakebase project:  $LAKEBASE_PROJECT"
echo "==> Lakebase branch:   $LAKEBASE_BRANCH"

# 1. Confirm the bundle-provisioned project/branch exists (deploy the bundle first if not).
if ! db postgres get-project "$LAKEBASE_PROJECT" >/dev/null 2>&1; then
  echo "ERROR: $LAKEBASE_PROJECT not found. Deploy the fraud_detection bundle first" >&2
  echo "       (it creates this project), or set LAKEBASE_PROJECT to the right target." >&2
  exit 1
fi

# 2. Resolve the database inside the branch (the bundle ships a single default database).
DATABASE=$(db postgres list-databases "$LAKEBASE_BRANCH" -o json \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print(d[0]['name'] if d else '')")
if [[ -z "$DATABASE" ]]; then
  echo "ERROR: no database found under $LAKEBASE_BRANCH." >&2
  exit 1
fi
echo "==> Lakebase database: $DATABASE"

# 3. Attach it to the app as the `postgres` resource (merged into existing resources).
echo "==> Attaching postgres resource to $APP_NAME"
EXISTING=$(db apps get "$APP_NAME" -o json | python3 -c "import json,sys;print(json.dumps(json.load(sys.stdin).get('resources',[])))")
PAYLOAD=$(BRANCH="$LAKEBASE_BRANCH" DATABASE="$DATABASE" EXISTING="$EXISTING" python3 - <<'PY'
import json, os
resources = [r for r in json.loads(os.environ["EXISTING"]) if r.get("name") != "postgres"]
resources.append({
    "name": "postgres",
    "postgres": {
        "branch": os.environ["BRANCH"],
        "database": os.environ["DATABASE"],
        "permission": "CAN_CONNECT_AND_CREATE",
    },
})
print(json.dumps({"update_mask": "resources", "app": {"resources": resources}}))
PY
)
TMP=$(mktemp)
printf '%s' "$PAYLOAD" > "$TMP"
db apps create-update "$APP_NAME" --json "@$TMP" >/dev/null
rm -f "$TMP"
echo "    attached."

cat <<EOF

────────────────────────────────────────────────────────────────────────────
Lakebase attached. Remaining per-workspace steps:

1. Edit app.yaml and set the five per-workspace values for THIS workspace:
     DATABRICKS_WAREHOUSE_ID   (databricks warehouses list)
     DATABRICKS_GENIE_SPACE_ID
     DATABRICKS_JOB_ID
     FRAUD_CATALOG / FRAUD_SCHEMA

2. Grant the app's service principal CAN_MANAGE_RUN on the scoring job
   (the Real-time page triggers it as the service principal).

3. Make sure each analyst who will use the app has:
     - Can use   on the SQL warehouse
     - Can run   on the Genie space
     - SELECT    on \$FRAUD_CATALOG.\$FRAUD_SCHEMA (the gold tables)

4. Publish the app. The review schema/tables are created automatically on first boot.
────────────────────────────────────────────────────────────────────────────
EOF

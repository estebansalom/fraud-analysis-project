#!/usr/bin/env bash
#
# print-app-ids.sh — print the resource IDs the App-Builder app needs, derived from the
# deployed `fraud_detection` bundle, plus a ready-to-paste App Builder prompt.
#
# Run AFTER the bundle is deployed (see the repo-root README "Setting up a new environment").
# The script finds the bundle root (nearest ancestor with databricks.yml) automatically, so it
# can be run from anywhere inside the repo.
#
# Usage:
#   ./scripts/print-app-ids.sh [--target <target>] [--profile <cli-profile>]
#
# Note: field names in `databricks bundle summary -o json` can vary by CLI version. Anything the
# script can't resolve is shown as "<MISSING …>"; fill those in from the summary / databricks.yml.
set -euo pipefail

TARGET="dev"
PROFILE_ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="$2"; shift 2;;
    --profile) PROFILE_ARGS=(--profile "$2"); shift 2;;
    *) echo "unknown argument: $1" >&2; exit 1;;
  esac
done

# Locate the bundle root so `databricks bundle summary` has its config.
find_root() {
  local d="$1"
  while [[ "$d" != "/" && -n "$d" ]]; do
    if [[ -f "$d/databricks.yml" || -f "$d/databricks.yaml" ]]; then echo "$d"; return 0; fi
    d="$(dirname "$d")"
  done
  return 1
}
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(find_root "$SCRIPT_DIR" || find_root "$PWD" || true)"
if [[ -z "$ROOT" ]]; then
  echo "ERROR: no databricks.yml found. Run this from inside the fraud_detection bundle repo." >&2
  exit 1
fi
cd "$ROOT"

db() { databricks "$@" "${PROFILE_ARGS[@]}"; }

SUMMARY="$(db bundle summary --target "$TARGET" -o json)"
ME="$(db current-user me -o json 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin).get('userName',''))" 2>/dev/null || true)"

SUMMARY_FILE="$(mktemp)"
printf '%s' "$SUMMARY" > "$SUMMARY_FILE"
trap 'rm -f "$SUMMARY_FILE"' EXIT

SUMMARY_FILE="$SUMMARY_FILE" TARGET="$TARGET" ME="$ME" python3 - <<'PY'
import json, os

s = json.load(open(os.environ["SUMMARY_FILE"]))
target = os.environ["TARGET"]
me = os.environ.get("ME") or "<you>"
res = s.get("resources", {}) or {}
variables = s.get("variables", {}) or {}

def var(name):
    v = variables.get(name, {})
    if isinstance(v, dict):
        return v.get("value") or v.get("default") or ""
    return v or ""

def rid(group, key, *fields):
    node = (res.get(group, {}) or {}).get(key, {}) or {}
    for f in fields:
        if node.get(f):
            return node[f]
    return ""

catalog   = var("catalog")
schema    = var("schema")
warehouse = var("warehouse_id")
job_id    = rid("jobs", "fraud_stream_simulation", "id")
genie_id  = rid("genie_spaces", "fraud_genie", "id", "space_id")
project   = rid("postgres_projects", "fraud_lakebase", "id", "name", "project_id")

if project and not project.startswith("projects/"):
    project = "projects/" + project
if not project:
    project = f"projects/fraud-analyst-hub-{target}"
branch   = f"{project}/branches/main"
database = f"{branch}/databases/databricks-postgres"
src      = f"/Workspace/Users/{me}/fraud-analysis-project/src/app"

def val(x, label):
    return x if x else f"<MISSING {label} — deploy the bundle first>"

line = "-" * 76
print(f"App resource IDs for the App-Builder app (target: {target})")
print(line)
print(f"  Source path       : {src}")
print(f"  Lakebase Project  : {project}")
print(f"  Lakebase Database : {database}")
print(f"  Job (stream sim)  : {val(job_id, 'job id')}")
print(f"  Genie Agent       : {val(genie_id, 'genie space id')}")
print(f"  SQL Warehouse     : {val(warehouse, 'warehouse id')}")
print(f"  Catalog / Schema  : {val(catalog, 'catalog')} / {val(schema, 'schema')}")
print(line)
print()
print("Ready-to-paste App Builder prompt:")
print()
print(
    f"I already built this app through App Builder in another workspace. Its source code is in\n"
    f"{src}. Redeploy this app in this workspace using that source code. Bind it to the resources\n"
    f"it needs, such as Lakebase Project: {project}, Lakebase Database: {database}, "
    f"Job: {job_id or '<job id>'}, Genie Agent: {genie_id or '<genie id>'}, "
    f"SQL Warehouse: {warehouse or '<warehouse id>'}, Catalog: {catalog or '<catalog>'}, "
    f"and Schema: {schema or '<schema>'}."
)
PY

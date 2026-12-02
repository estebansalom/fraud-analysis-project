"""Apply the fraud project's ABAC governance: governed tags, policy UDFs, column tags, policies, grants.

Runs every *.sql file in --sql-dir in name order on a SQL warehouse (Statement Execution API), as the
job's run-as identity. {{placeholders}} in the files are replaced with the bundle values passed as
arguments; values are validated so they can only be used as backtick-quoted identifiers.

Re-runnable:
* CREATE GOVERNED TAG failing with ALREADY_EXISTS is ignored (the files follow it with an ALTER).
* Statements on a table that doesn't exist yet (e.g. gold_scored_transactions before a model is trained)
  are skipped with a warning. Both its tags and its grants are skipped, so nobody gets access to it
  untagged; re-run the job once the table exists.
Any other error fails the job.
"""

import argparse
import glob
import os
import re
import time

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState

PLACEHOLDERS = (
    "catalog", "schema", "engineers_group", "investigators_group", "analysts_group", "pipeline_run_as", "model_name"
)
# Identifiers, group names and user / service principal names. No backticks, quotes or semicolons.
SAFE_VALUE = re.compile(r"^[A-Za-z0-9_.@+ -]+$")
MISSING_TABLE = ("TABLE_OR_VIEW_NOT_FOUND", "TABLE_DOES_NOT_EXIST")


def split_statements(sql: str) -> list[str]:
    """Split a SQL script on ';' outside quotes, backticks and -- comments."""
    statements, buf, quote, i = [], [], None, 0
    while i < len(sql):
        ch = sql[i]
        if quote:
            buf.append(ch)
            if ch == quote:
                quote = None
        elif ch in ("'", '"', "`"):
            quote = ch
            buf.append(ch)
        elif sql.startswith("--", i):
            end = sql.find("\n", i)
            i = len(sql) if end == -1 else end
            continue
        elif ch == ";":
            statements.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
        i += 1
    statements.append("".join(buf).strip())
    return [s for s in statements if s]


def render(sql: str, values: dict[str, str]) -> str:
    for key, value in values.items():
        sql = sql.replace("{{" + key + "}}", value)
    leftover = re.findall(r"\{\{(\w+)\}\}", sql)
    if leftover:
        raise ValueError(f"Unknown placeholders: {sorted(set(leftover))}")
    return sql


def execute(w: WorkspaceClient, warehouse_id: str, statement: str):
    """Run one statement; return (ok, error_message)."""
    resp = w.statement_execution.execute_statement(statement=statement, warehouse_id=warehouse_id, wait_timeout="50s")
    while resp.status.state in (StatementState.PENDING, StatementState.RUNNING):
        time.sleep(2)
        resp = w.statement_execution.get_statement(resp.statement_id)
    if resp.status.state == StatementState.SUCCEEDED:
        return True, None
    err = resp.status.error
    return False, f"{err.error_code}: {err.message}" if err else str(resp.status.state)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--warehouse-id", required=True)
    parser.add_argument("--sql-dir", required=True)
    for key in PLACEHOLDERS:
        parser.add_argument("--" + key.replace("_", "-"), dest=key, required=True)
    args = parser.parse_args()

    values = {key: getattr(args, key).strip() for key in PLACEHOLDERS}
    for key, value in values.items():
        if not SAFE_VALUE.match(value):
            raise ValueError(f"Unsafe value for {key}: {value!r}")

    w = WorkspaceClient()
    files = sorted(glob.glob(os.path.join(args.sql_dir, "*.sql")))
    if not files:
        raise FileNotFoundError(f"No .sql files in {args.sql_dir}")

    skipped, failed, ran = [], [], 0
    for path in files:
        print(f"== {os.path.basename(path)}")
        with open(path) as f:
            statements = split_statements(render(f.read(), values))
        for stmt in statements:
            head = " ".join(stmt.split())[:140]
            ok, error = execute(w, args.warehouse_id, stmt)
            if ok:
                ran += 1
                print(f"  ok      {head}")
            elif stmt.upper().startswith("CREATE GOVERNED TAG") and "ALREADY_EXISTS" in error.upper().replace(" ", "_"):
                print(f"  exists  {head}")
            elif any(code in error for code in MISSING_TABLE):
                skipped.append(head)
                print(f"  SKIPPED {head}\n          {error}")
            else:
                failed.append(head)
                print(f"  FAILED  {head}\n          {error}")

    print(f"\n{ran} statements succeeded, {len(skipped)} skipped (missing table), {len(failed)} failed")
    if skipped:
        print("Re-run this job once the missing tables exist to tag and grant them.")
    if failed:
        raise RuntimeError(f"{len(failed)} governance statements failed (see log above)")


if __name__ == "__main__":
    main()

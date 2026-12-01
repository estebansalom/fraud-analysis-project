// Points the type-generation sample values of :catalog / :schema in config/queries/*.sql
// (`-- @param catalog STRING = ...`, `-- @param schema STRING = ...`) at FRAUD_CATALOG / FRAUD_SCHEMA,
// which the bundle sets per target from var.catalog / var.schema (resources/fraud_analyst_hub.app.yml).
// Runs before `appkit generate-types`, so the queries are described against tables that exist in the
// deploy target's workspace. The runtime queries still bind the real values served by GET /api/config.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const QUERIES_DIR = 'config/queries';
const UC_NAME = /^[A-Za-z0-9_-]+$/;
const values = { catalog: process.env.FRAUD_CATALOG, schema: process.env.FRAUD_SCHEMA };

if (!values.catalog || !values.schema) {
  // Visible in the app's deployment logs: type generation will use the sample values committed in the queries
  console.warn(
    'set-typegen-params: WARNING FRAUD_CATALOG / FRAUD_SCHEMA are not set in the build environment ' +
      `(FRAUD_CATALOG=${JSON.stringify(values.catalog ?? null)}, FRAUD_SCHEMA=${JSON.stringify(values.schema ?? null)}); ` +
      'type generation keeps the sample values committed in config/queries/*.sql',
  );
  process.exit(0);
}
for (const [name, value] of Object.entries(values)) {
  if (!UC_NAME.test(value)) {
    console.error(`set-typegen-params: invalid ${name} ${JSON.stringify(value)} (expected a Unity Catalog name)`);
    process.exit(1);
  }
}

let updated = 0;
for (const file of readdirSync(QUERIES_DIR).filter((f) => f.endsWith('.sql'))) {
  const path = join(QUERIES_DIR, file);
  const before = readFileSync(path, 'utf8');
  const after = before
    .replace(/^(--\s*@param\s+catalog\s+STRING\s*=\s*).*$/m, `$1${values.catalog}`)
    .replace(/^(--\s*@param\s+schema\s+STRING\s*=\s*).*$/m, `$1${values.schema}`);
  if (after !== before) {
    writeFileSync(path, after);
    updated += 1;
  }
}
console.log(`set-typegen-params: ${values.catalog}.${values.schema} set in ${updated} query file(s)`);

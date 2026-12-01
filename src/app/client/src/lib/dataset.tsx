import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { sql } from '@databricks/appkit-ui/js';

// Unity Catalog location of the gold tables, served by GET /api/config (FRAUD_CATALOG / FRAUD_SCHEMA).
export interface DatasetConfig {
  catalog: string;
  schema: string;
}

function isDatasetConfig(value: unknown): value is DatasetConfig {
  if (typeof value !== 'object' || value === null) return false;
  const { catalog, schema } = value as Record<string, unknown>;
  return typeof catalog === 'string' && catalog !== '' && typeof schema === 'string' && schema !== '';
}

const DatasetContext = createContext<DatasetConfig | null>(null);

// Loads the dataset location once and only renders the app when it is known, so every
// analytics query can bind :catalog / :schema from the first render.
export function DatasetProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<DatasetConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/config')
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok || !isDatasetConfig(body)) throw new Error(`Could not load the dataset configuration (HTTP ${res.status})`);
        if (!cancelled) setConfig({ catalog: body.catalog, schema: body.schema });
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <div className="p-6 text-sm text-destructive">{error}</div>;
  if (!config) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  return <DatasetContext.Provider value={config}>{children}</DatasetContext.Provider>;
}

// :catalog / :schema parameters for analytics queries (spread into each query's parameters).
export function useDatasetParams() {
  const config = useContext(DatasetContext);
  if (!config) throw new Error('useDatasetParams must be used inside <DatasetProvider>');
  return useMemo(
    () => ({ catalog: sql.string(config.catalog), schema: sql.string(config.schema) }),
    [config.catalog, config.schema],
  );
}

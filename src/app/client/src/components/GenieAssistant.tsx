import { useEffect, useState } from 'react';
import {
  GenieChat,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@databricks/appkit-ui/react';
import { Sparkles, ShieldCheck } from 'lucide-react';

/**
 * Natural-language assistant over the fraud tables, backed by a Databricks Genie space.
 * Queries run on behalf of the signed-in analyst (OBO, `genie` scope), so answers respect
 * that analyst's own Unity Catalog permissions. GenieChat renders streaming status, the
 * generated SQL and the result table; we add the identity, disclaimer and governance notes.
 */
export default function GenieAssistant() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/whoami')
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { email?: string } | null) => setEmail(b?.email ?? null))
      .catch(() => undefined);
  }, []);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Ask the data
          </CardTitle>
          <CardDescription>
            Ask in plain English, e.g. “largest confirmed fraud transfers last week” or “fraud rate by
            transaction type”.
          </CardDescription>
        </div>
        <Badge variant="outline" className="shrink-0 gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-success" />
          {email ?? 'Signed in'}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="h-[460px] overflow-hidden rounded-lg border bg-background">
          <GenieChat alias="default" placeholder="Ask a question about fraud or valid transactions…" />
        </div>
        <p className="text-xs text-muted-foreground">
          AI-generated via Databricks Genie — review the generated SQL shown with each answer before acting.
          Queries run as the signed-in analyst, so results follow your own data permissions.
        </p>
      </CardContent>
    </Card>
  );
}

import { useEffect, useState } from 'react';
import {
  GenieChat,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { Sparkles, ShieldCheck } from 'lucide-react';

// GenieChat keys its conversation off the `conversationId` URL search param. React Router
// drops that param when you switch tabs (the path changes), so we mirror it into
// sessionStorage and restore it on return — the conversation survives navigation and is
// only forgotten when a new chat is started (which clears the param).
const CONV_PARAM = 'conversationId';
const CONV_STORE = 'genie:conversationId';

/**
 * Natural-language assistant over the fraud tables, backed by a Databricks Genie space.
 * Queries run on behalf of the signed-in analyst (OBO, `genie` scope), so answers respect
 * that analyst's own Unity Catalog permissions. GenieChat renders streaming status, the
 * generated SQL and the result table; we add the identity, disclaimer and governance notes.
 */
export default function GenieAssistant() {
  const [email, setEmail] = useState<string | null>(null);
  // Gate the chat until we've restored any saved conversation id into the URL, so the
  // GenieChat hook reads the restored id on its first render instead of starting fresh.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void fetch('/api/whoami')
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { email?: string } | null) => setEmail(b?.email ?? null))
      .catch(() => undefined);
  }, []);

  // Restore the last conversation id into the URL before GenieChat mounts.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.get(CONV_PARAM)) {
        const saved = sessionStorage.getItem(CONV_STORE);
        if (saved) {
          url.searchParams.set(CONV_PARAM, saved);
          window.history.replaceState({}, '', url.toString());
        }
      }
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  // While the assistant is open, keep sessionStorage in sync with the live conversation id.
  // Starting a new chat removes the param → we drop the saved id so the next visit is fresh.
  useEffect(() => {
    if (!ready) return;
    const path = window.location.pathname;
    const sync = () => {
      // Don't touch storage while a tab switch is mid-flight (path already changed).
      if (window.location.pathname !== path) return;
      try {
        const id = new URLSearchParams(window.location.search).get(CONV_PARAM);
        if (id) sessionStorage.setItem(CONV_STORE, id);
        else sessionStorage.removeItem(CONV_STORE);
      } catch {
        /* ignore */
      }
    };
    sync();
    const t = setInterval(sync, 1000);
    return () => clearInterval(t);
  }, [ready]);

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
          {ready ? (
            <GenieChat alias="default" placeholder="Ask a question about fraud or valid transactions…" />
          ) : (
            <Skeleton className="h-full w-full" />
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          AI-generated via Databricks Genie — review the generated SQL shown with each answer before acting.
          Queries run as the signed-in analyst, so results follow your own data permissions.
        </p>
      </CardContent>
    </Card>
  );
}

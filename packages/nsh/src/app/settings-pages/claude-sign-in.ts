import { effect, signal } from "nsh";
import type { Accessor } from "nsh";

import { findIntegrationForProvider, getSignInMethods } from "@/components/sections/providers/providerAuth";
import { hasClaudeConnection } from "@/components/sections/usage/claudeConnection";
import { loadIntegrationCatalog, peekIntegrationCatalog } from "@/lib/opencode/integration-catalog";

import type { ClaudeCodeSignInLookup } from "../../ui/claude-code-sign-in";

type Integrations = Parameters<typeof findIntegrationForProvider>[0];

const lookupFrom = (integrations: Integrations): ClaudeCodeSignInLookup => ({
  state: "ready",
  hasClaudeConnection: hasClaudeConnection(integrations),
  signInMethods: getSignInMethods(findIntegrationForProvider(integrations, "claude-code")),
});

export function claudeSignInLookup(wanted: Accessor<boolean>): Accessor<ClaudeCodeSignInLookup> {
  const lookup = signal<ClaudeCodeSignInLookup>({ state: "loading" });
  effect(() => {
    if (!wanted()) return;
    let open = true;
    const cached = peekIntegrationCatalog();
    lookup.set(cached ? lookupFrom(cached.integrations) : { state: "loading" });
    loadIntegrationCatalog().then(
      (catalog) => { if (open) lookup.set(lookupFrom(catalog.integrations)); },
      (error) => {
        console.error("Failed to load the Claude Code sign-in:", error);
        if (open) lookup.update((current) => (current.state === "loading" ? { state: "failed" } : current));
      },
    );
    return () => { open = false; };
  });
  return lookup;
}

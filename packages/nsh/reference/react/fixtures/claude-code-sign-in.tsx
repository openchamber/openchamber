import { useEffect, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { ClaudeCodeSignIn } from "@/components/sections/usage/ClaudeCodeSignIn";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { opencodeClient } from "@/lib/opencode/client";
import { loadIntegrationCatalog } from "@/lib/opencode/integration-catalog";

import { claudeCodeSignInLocale, claudeCodeSignInStates } from "../../../src/ui/claude-code-sign-in.states";
import type { ClaudeCodeSignInState } from "../../../src/ui/claude-code-sign-in.states";
import { Tagger } from "./tag";

function fixtureClient(state: ClaudeCodeSignInState, read = state.read) {
  const location = { directory: "/claude-sign-in-fixture" };
  return OpenCode.make({
    baseUrl: window.location.origin,
    fetch: async (request) => {
      const { pathname } = new URL(request instanceof Request ? request.url : String(request));
      if (pathname === "/api/plugin") {
        return Response.json({ location, data: [{ source: { type: "sdk" }, state: { status: "active" }, features: {} }] });
      }
      if (pathname === "/api/integration") {
        if (read === "loading") return new Promise<Response>(() => {});
        if (read === "ready") return Response.json({ location, data: state.integrations });
        return new Response(null, { status: 503 });
      }
      return Response.json({ location, data: [] });
    },
  });
}

function NotConfigured({ id }: { id: string }) {
  const { t } = useI18n();
  return (
    <>
      <p data-testid={`${id}-fallback-title`} className="typography-ui-label font-medium text-[var(--status-warning)]">
        {t("settings.usage.page.state.providerNotConfiguredTitle")}
      </p>
      <p data-testid={`${id}-fallback-description`} className="typography-meta text-[var(--status-warning)]/80 mt-1">
        {t("settings.usage.page.state.providerNotConfiguredDescription")}
      </p>
    </>
  );
}

function tagSignInParts(root: HTMLElement) {
  for (const { id, view } of claudeCodeSignInStates) {
    if (view === "empty" || view === "not-configured") continue;
    const frame = root.querySelector(`[data-testid="${id}"]`);
    frame?.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-title`);
    if (view === "command") {
      frame?.querySelector(":scope > div > p")?.setAttribute("data-testid", `${id}-hint`);
      frame?.querySelector(":scope > div > code")?.setAttribute("data-testid", `${id}-command`);
    }
  }
}

export function ClaudeCodeSignInFixture() {
  const [mounted, setMounted] = useState(false);
  const [cacheReady, setCacheReady] = useState(false);
  useLayoutEffect(() => {
    const seed = claudeCodeSignInStates.find((state) => state.read === "cached-failure");
    if (!seed) throw new Error("Missing cached catalog case");
    const previousLocale = useI18nStore.getState();
    const previousClient = opencodeClient.getSdkClient;
    const previousScopedClient = opencodeClient.getScopedSdkClient;
    const previousDirectory = opencodeClient.getDirectory();
    const reads = claudeCodeSignInStates.filter((state) => state !== seed).map((state) => fixtureClient(state));
    const idleClient = fixtureClient(seed, "failed");
    const seedClient = fixtureClient(seed, "ready");
    opencodeClient.setDirectory(undefined);
    opencodeClient.getSdkClient = () => reads.shift() ?? idleClient;
    opencodeClient.getScopedSdkClient = () => seedClient;
    useI18nStore.setState({ locale: claudeCodeSignInLocale, dictionary: french });
    setMounted(true);
    return () => {
      opencodeClient.getSdkClient = previousClient;
      opencodeClient.getScopedSdkClient = previousScopedClient;
      opencodeClient.setDirectory(previousDirectory);
      useI18nStore.setState(previousLocale);
    };
  }, []);

  return (
    <I18nProvider>
      {mounted && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {claudeCodeSignInStates.map(({ id, width, direction, read, fallback }) => (
            <div key={id} dir={direction} data-testid={id} style={{ width }}>
              {(read !== "cached-failure" || cacheReady) && (
                <ClaudeCodeSignIn
                  notConnected={fallback === "not-configured"
                    ? <NotConfigured id={id} />
                    : fallback === "null" ? null : undefined}
                  onSignedIn={() => undefined}
                />
              )}
            </div>
          ))}
          <SeedCatalog onReady={setCacheReady} />
          <Tagger apply={tagSignInParts} />
        </div>
      )}
    </I18nProvider>
  );
}

function SeedCatalog({ onReady }: { onReady: (ready: boolean) => void }) {
  useEffect(() => {
    let active = true;
    void loadIntegrationCatalog(null).then(() => {
      if (active) onReady(true);
    });
    return () => { active = false; };
  }, [onReady]);
  return null;
}

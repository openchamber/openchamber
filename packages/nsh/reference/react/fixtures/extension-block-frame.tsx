import { OpenCode } from "@opencode/client";
import { useInsertionEffect, useLayoutEffect } from "react";

import { ExtensionBlockFrame } from "@/components/chat/uiBlocks/ExtensionBlockFrame";
import { ensureKitStyles } from "@/components/chat/lib/visualKit";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import { useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { SyncProvider } from "@/sync/sync-context";

import {
  EXTENSION_BLOCK_GRANT_FIXTURE,
  EXTENSION_BLOCK_LOCALE,
  EXTENSION_BLOCK_RESIZED_HEIGHT,
  extensionBlockFrameStates,
} from "../../../src/ui/extension-block-frame.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag, Tagger } from "./tag";

const installed = [...new Set(extensionBlockFrameStates.filter(({ pane }) => pane !== "missing").map(({ props }) => props.block.guestId))]
  .map((id): InstalledGuest => ({
    id,
    name: "Fixture chart",
    icon: "bar-chart",
    capabilities: { requested: [], granted: [] },
  }));

const sdk = OpenCode.make({
  baseUrl: "https://sync.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    return Response.json(path.endsWith("/session/active") ? {} : { data: [] });
  },
});

function tagPaneParts(root: HTMLElement) {
  for (const { id, pane } of extensionBlockFrameStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (pane !== "retry" || frame?.getBoundingClientRect().height === EXTENSION_BLOCK_RESIZED_HEIGHT) {
      frame?.querySelector("iframe")?.setAttribute("data-testid", `${id}-content`);
    }
    frame?.querySelector("button")?.setAttribute("data-testid", `${id}-button`);
    if (pane === "throw") frame?.firstElementChild?.setAttribute("data-testid", `${id}-unavailable`);
  }
}

export function ExtensionBlockFrameFixture() {
  useInsertionEffect(ensureKitStyles, []);
  useLayoutEffect(() => {
    const guests = useGuestsStore.getState();
    const i18n = useI18nStore.getState();
    useGuestsStore.setState({ guests: installed, status: "ready", runtimeKey: getRuntimeKey() });
    useI18nStore.setState({ locale: EXTENSION_BLOCK_LOCALE, dictionary: dict });
    const originalFetch = globalThis.fetch;
    let retryGrants = 0;
    globalThis.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input.toString(), location.href).pathname;
      if (path.startsWith("/api/guests/extension-block-frame-") && path.endsWith("/frame-grant")) {
        const retry = path.endsWith("/extension-block-frame-retry/frame-grant");
        if (retry && retryGrants++ === 0) return new Response(null, { status: 503 });
        const grant = retry ? `${EXTENSION_BLOCK_GRANT_FIXTURE}-retry` : EXTENSION_BLOCK_GRANT_FIXTURE;
        return Response.json({ grant, expiresAt: Date.now() + 120_000 });
      }
      return originalFetch(input, init);
    };
    return () => {
      globalThis.fetch = originalFetch;
      useGuestsStore.setState(guests);
      useI18nStore.setState(i18n);
    };
  }, []);
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    const retryFrame = root?.querySelector('[data-testid="extension-block-frame-retry"]');
    if (!root || !retryFrame) return;
    const observer = new ResizeObserver(() => tagPaneParts(root));
    observer.observe(retryFrame);
    return () => observer.disconnect();
  }, []);

  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/extension-block-frame-fixture">
        <Tagger apply={tagPaneParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {extensionBlockFrameStates.map(({ id, width, direction, pane, props }) => {
            const frame = (
              <Tag id={id}>
                <ExtensionBlockFrame {...props} answer={async () => {}} />
              </Tag>
            );
            return (
              <div
                key={id}
                dir={direction}
                data-testid={`${id}-frame`}
                className={props.nested ? "oc-box" : undefined}
                style={{ width, padding: 0, background: "none", borderRadius: 0 }}
              >
                {pane === "throw" ? <ThemeSystemContext.Provider value={undefined}>{frame}</ThemeSystemContext.Provider> : frame}
              </div>
            );
          })}
        </div>
      </SyncProvider>
    </LogoProviders>
  );
}

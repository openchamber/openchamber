import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { SideChatSessionLine } from "@/components/layout/SideChatSessionLine";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { sideChatSessionLineProviders, sideChatSessionLineStates } from "../../../src/ui/side-chat-session-line.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://side-chat.test", fetch: () => new Promise<Response>(() => {}) });

useGlobalSessionsStore.setState({ entityById: new Map(sideChatSessionLineStates.map(({ session }) => [session.id, session])) });
const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input.toString(), window.location.href);
  return url.pathname.startsWith("/api/") ? new Promise<Response>(() => {}) : originalFetch(input, init);
};
const showProviders = () => {
  if (useConfigStore.getState().providers !== sideChatSessionLineProviders) useConfigStore.setState({ providers: sideChatSessionLineProviders });
};
showProviders();
useConfigStore.subscribe(showProviders);

export function SideChatSessionLineFixture() {
  const [api] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={api}>
        <SyncProvider sdk={sdk} directory="/work/openchamber">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {sideChatSessionLineStates.map(({ id, width, direction, session }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <SideChatSessionLine sessionId={session.id} directory={session.directory} />
              </div>
            ))}
            <Tagger
              apply={(root) => {
                for (const { id } of sideChatSessionLineStates) {
                  const line = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                  if (!line) continue;
                  line.setAttribute("data-testid", id);
                  const spans = [...line.querySelectorAll(":scope > span")];
                  const tail = spans.find((span) => span.classList.contains("grow"));
                  if (spans[0] && spans[0] !== tail && !spans[0].classList.contains("shrink")) spans[0].setAttribute("data-testid", `${id}-project`);
                  tail?.setAttribute("data-testid", `${id}-tail`);
                }
              }}
            />
          </div>
        </SyncProvider>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}

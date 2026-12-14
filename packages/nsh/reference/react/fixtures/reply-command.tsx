import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { OpenCode } from "@opencode/client";

import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { ReplyCommandCode } from "@/components/chat/markdown/ReplyCommand";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  REPLY_DIRECTORY,
  REPLY_LANGUAGE,
  REPLY_SESSION,
  replyCommandMessages,
  replyCommandStates,
  replyMessageID,
} from "../../../src/ui/reply-command.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const dark = new URLSearchParams(location.search).get("scheme") === "dark";
const lightTheme = getDefaultTheme(false);
const darkTheme = getDefaultTheme(true);
const currentTheme = dark ? darkTheme : lightTheme;
const theme: ThemeContextValue = {
  currentTheme,
  availableThemes: [lightTheme, darkTheme],
  customThemeIds: [],
  setTheme: () => {},
  customThemesLoading: false,
  reloadCustomThemes: async () => {},
  importTheme: async () => currentTheme,
  deleteImportedTheme: async () => {},
  isSystemPreference: false,
  setSystemPreference: () => {},
  themeMode: dark ? "dark" : "light",
  setThemeMode: () => {},
  lightThemeId: lightTheme.metadata.id,
  darkThemeId: darkTheme.metadata.id,
  setLightThemePreference: () => {},
  setDarkThemePreference: () => {},
};

const sdk = OpenCode.make({
  baseUrl: "https://reply-command.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    const body = path.endsWith("/location") ? { directory: REPLY_DIRECTORY, project: { id: "project", directory: REPLY_DIRECTORY, canonical: REPLY_DIRECTORY } } : path.endsWith("/session/active") ? {} : { data: [] };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  },
});

const messages = replyCommandStates.flatMap(replyCommandMessages);

function Seeded({ children }: { children: ReactNode }) {
  const store = useDirectoryStore(REPLY_DIRECTORY);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const seed = () => store.setState({ message: { ...store.getState().message, [REPLY_SESSION]: messages } });
    seed();
    const again = window.setTimeout(seed, 300);
    setReady(true);
    return () => window.clearTimeout(again);
  }, [store]);
  return ready ? <>{children}</> : null;
}

function tag(root: HTMLElement) {
  for (const { id } of replyCommandStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (!frame) continue;
    frame.querySelector("[data-reply-command-run]")?.setAttribute("data-testid", `${id}-run`);
    frame.querySelector("[data-reply-command-terminal]")?.setAttribute("data-testid", `${id}-terminal`);
    const output = frame.querySelector("[data-reply-command-output]");
    if (!output) continue;
    output.setAttribute("data-testid", `${id}-output`);
    output.children[0]?.setAttribute("data-testid", `${id}-output-status`);
    output.children[1]?.setAttribute("data-testid", `${id}-output-scroller`);
  }
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", "reply-command-idle-run-tooltip");
}

export function ReplyCommandCodeFixture() {
  const [api] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <ThemeSystemContext.Provider value={theme}>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory={REPLY_DIRECTORY}>
            <Seeded>
              <PortalsInFixture />
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
                {replyCommandStates.map((state) => (
                  <div key={state.id} data-testid={state.id} dir={state.direction} style={{ width: state.width }}>
                    <ChatSurfaceContext.Provider value={state.terminal ? "default" : "mini-chat"}>
                      <ReplyCommandCode
                        reply={{ sessionId: REPLY_SESSION, messageId: replyMessageID(state.id) }}
                        directory={REPLY_DIRECTORY}
                        language={REPLY_LANGUAGE}
                        source={state.source}
                      >
                        {({ button, output }) => (
                          <div style={{ width: "100%" }}>
                            <div data-testid={`${state.id}-actions`} style={{ display: "flex", alignItems: "center" }}>
                              {button}
                            </div>
                            {output}
                          </div>
                        )}
                      </ReplyCommandCode>
                    </ChatSurfaceContext.Provider>
                  </div>
                ))}
              </div>
              <Tagger apply={tag} />
            </Seeded>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
}

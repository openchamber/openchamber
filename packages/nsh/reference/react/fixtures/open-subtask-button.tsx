import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnActionsContext, ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { OpenSubtaskButton } from "@/components/chat/message/parts/toolRow/OpenSubtaskButton";
import { getDeviceInfo } from "@/lib/device";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  openSubtaskButtonDirectory as directory,
  openSubtaskButtonLocale,
  openSubtaskButtonStates,
} from "../../../src/ui/open-subtask-button.states";

const sdk = OpenCode.make({
  baseUrl: "http://open-subtask.test",
  fetch: async () => Response.json([]),
});

export function OpenSubtaskButtonFixture() {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [leaked, setLeaked] = useState<ReadonlySet<string>>(new Set());
  const [ready, setReady] = useState(false);
  const recordOpen = (sessionId: string | null, openedDirectory: string | null | undefined, route: "panel" | "mobile" | "pinned") => {
    if (sessionId && openedDirectory === directory && openSubtaskButtonStates.some((state) => state.id === sessionId && state.route === route)) {
      setOpened((previous) => new Set(previous).add(sessionId));
    }
  };

  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { currentDirectory } = useDirectoryStore.getState();
    const { openContextPanelTab } = useUIStore.getState();
    const { setCurrentSession } = useSessionUIStore.getState();
    getDeviceInfo();
    useI18nStore.setState({ locale: openSubtaskButtonLocale, dictionary: french });
    useDirectoryStore.setState({ currentDirectory: "" });
    useUIStore.setState({
      openContextPanelTab: (path, tab) => {
        if (tab.mode === "chat" && tab.readOnly && tab.dedupeKey?.startsWith("session:")) {
          recordOpen(tab.dedupeKey.slice("session:".length), path, "panel");
        }
      },
    });
    useSessionUIStore.setState({ setCurrentSession: (id, path) => recordOpen(id, path, "mobile") });
    setReady(true);
    return () => {
      useI18nStore.setState({ locale, dictionary });
      useDirectoryStore.setState({ currentDirectory });
      useUIStore.setState({ openContextPanelTab });
      useSessionUIStore.setState({ setCurrentSession });
    };
  }, []);

  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      const buttons = openSubtaskButtonStates.map(({ id }) => {
        const button = fixture.querySelector(`[data-testid="${id}-frame"] button`);
        button?.setAttribute("data-testid", id);
        return button;
      });
      for (const popup of document.querySelectorAll('[data-slot="tooltip-content"]')) {
        const button = buttons.find((target) => target?.getAttribute("aria-label") === popup.textContent);
        if (!button) continue;
        popup.setAttribute("data-testid", `${button.getAttribute("data-testid")}-tooltip`);
        const portal = [...document.body.children].find((child) => child !== fixture && child.contains(popup));
        if (portal) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);

  return ready ? (
    <SyncProvider sdk={sdk} directory={directory}>
      <I18nProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 48 }}>
          {openSubtaskButtonStates.map(({ id, width, direction, agent, route }) => (
            <ChatColumnSessionContext.Provider key={id} value={route === "none"
              ? { sessionId: null, directory: null }
              : { sessionId: "ses_fixture_parent", directory }}>
              <ChatColumnActionsContext.Provider value={{
                pinned: route === "pinned",
                openSession: (sessionId, path) => recordOpen(sessionId, path, "pinned"),
                openTimelineDialog: () => {},
                focusInput: () => {},
              }}>
                <div
                  dir={direction}
                  data-testid={`${id}-frame`}
                  onPointerDown={() => setLeaked((previous) => new Set(previous).add(id))}
                  onClick={() => setLeaked((previous) => new Set(previous).add(id))}
                  style={{ position: "relative", display: "flex", alignItems: "center", height: 36, width }}
                >
                  <OpenSubtaskButton sessionId={id} agent={agent} isMobile={route === "mobile"} />
                  {opened.has(id) ? (
                    <span data-testid={`${id}-opened`} style={{ position: "absolute", insetInlineStart: 0, bottom: 0, width: 1, height: 1 }} />
                  ) : null}
                  {leaked.has(id) ? (
                    <span data-testid={`${id}-parent-pressed`} style={{ position: "absolute", insetInlineEnd: 0, bottom: 0, width: 1, height: 1 }} />
                  ) : null}
                </div>
              </ChatColumnActionsContext.Provider>
            </ChatColumnSessionContext.Provider>
          ))}
        </div>
      </I18nProvider>
    </SyncProvider>
  ) : null;
}

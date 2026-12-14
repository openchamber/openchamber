import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { MiniChatLayout } from "@/components/mini-chat/MiniChatLayout";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import type { Message, Session } from "@/lib/opencode/model";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useDirectoryStore as useSyncDirectoryStore } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { miniChatDirectory, miniChatHeight, miniChatLayoutStates, miniChatProject, miniChatSessionID, miniChatTitle } from "../../../src/ui/mini-chat-layout.states";
import type { MiniChatLayoutState } from "../../../src/ui/mini-chat-layout.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://mini-chat.test", fetch: () => new Promise<Response>(() => {}) });
const web = createWebAPIs();
const runtime = {
  ...web,
  git: { ...web.git, checkIsGitRepository: async () => false },
};

function FixtureLayout({ state }: { state: MiniChatLayoutState }) {
  const i18n = useI18n();
  const store = useSyncDirectoryStore(miniChatDirectory);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const session: Session = {
      id: miniChatSessionID, directory: miniChatDirectory, projectID: miniChatProject.id,
      title: state.session === "titled" ? miniChatTitle : "  ", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    };
    const messageBase = { id: "msg_fixture", sessionID: miniChatSessionID, time: { created: 1, completed: 2 } };
    const messages: Message[] = state.usage === "compacted" ? [{
      ...messageBase, role: "compaction", reason: "auto", status: "completed", summary: "Shortened context",
    }] : state.usage === "measured" ? [{
      ...messageBase, role: "assistant", agent: "fixture", providerID: "fixture", modelID: "fixture",
      tokens: { total: 1200, input: 1000, output: 200, reasoning: 0, cache: { read: 0, write: 0 } },
    }] : [];
    store.setState({ session: state.session ? [session] : [], message: { [miniChatSessionID]: messages } });
    setReady(true);
  }, [state, store]);
  const textDirection = state.direction ?? "ltr";
  return (
    <I18nContext.Provider value={{ ...i18n, direction: textDirection }}>
      <DirectionProvider direction={textDirection}>
        {ready ? <MiniChatLayout mode={state.mode} unavailable={state.unavailable} autoOpenDraft={state.autoOpenDraft} /> : null}
      </DirectionProvider>
    </I18nContext.Provider>
  );
}

function applyState(state: MiniChatLayoutState, draft: ReturnType<typeof useSessionUIStore.getState>["newSessionDraft"]) {
  const nativeFrame = state.id === "linux";
  window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron", nativeFrame };
  window.__OPENCHAMBER_PLATFORM__ = state.window === "windows" ? "win32" : state.id === "linux" ? "linux" : "darwin";
  window.__OPENCHAMBER_MACOS_MAJOR__ = state.window === "mac15" ? 15 : state.window === "mac26" ? 26 : 0;
  let pinned = !state.unpinned;
  Object.assign(window, {
    __OPENCHAMBER_DESKTOP__: {
      invoke: async (command: string, args: { pinned?: boolean }) => {
        if (command === "desktop_get_window_pinned") return { pinned };
        if (command === "desktop_set_window_pinned") {
          if (state.pinFails) throw new Error("Window pin rejected");
          pinned = args.pinned ?? pinned;
        }
        if (command === "desktop_focus_main_window") return { focused: !state.focusFails };
        return null;
      },
    },
  });
  useUIStore.setState({ desktopWindowControlsPosition: state.side ?? "right", isSessionDropdownOpen: false });
  useDirectoryStore.setState({ currentDirectory: miniChatDirectory });
  useSessionUIStore.setState({
    currentSessionId: state.session ? miniChatSessionID : null,
    currentSessionDirectory: state.session ? miniChatDirectory : null,
    newSessionDraft: {
      ...draft, open: !!state.draftTarget, target: state.draftTarget === "chat" ? "chat" : draft.target,
      directoryOverride: state.draftTarget === "project" ? miniChatDirectory : null,
      selectedProjectId: state.draftTarget === "project" ? miniChatProject.id : null,
    },
  });
}

function Fixtures() {
  const { t } = useI18n();
  const [state, setState] = useState<MiniChatLayoutState>(miniChatLayoutStates[0]);
  const [draft] = useState(() => useSessionUIStore.getState().newSessionDraft);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const sessionUI = useSessionUIStore.getState();
    const directory = useDirectoryStore.getState();
    const projects = useProjectsStore.getState();
    const hostKeys = ["__OPENCHAMBER_DESKTOP__", "__OPENCHAMBER_ELECTRON__", "__OPENCHAMBER_PLATFORM__", "__OPENCHAMBER_MACOS_MAJOR__"];
    const originals = hostKeys.map((key) => [key, Object.getOwnPropertyDescriptor(window, key)] as const);
    useProjectsStore.setState({ projects: [{ ...miniChatProject, addedAt: 1, lastOpenedAt: 1 }], activeProjectId: miniChatProject.id });
    applyState(miniChatLayoutStates[0], draft);
    setReady(true);
    return () => {
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
      useUIStore.setState(ui);
      useSessionUIStore.setState(sessionUI);
      useDirectoryStore.setState(directory);
      useProjectsStore.setState(projects);
    };
  }, [draft]);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector('[data-testid="mini-chat-layout-frame"]');
    frame?.firstElementChild?.setAttribute("data-testid", "mini-chat-layout");
    const header = frame?.querySelector("header");
    header?.setAttribute("data-testid", "mini-chat-layout-header");
    for (const button of header?.querySelectorAll("button") ?? []) {
      const label = button.getAttribute("aria-label");
      if (label === t("sessions.switcher.openAria")) {
        button.setAttribute("data-testid", "mini-chat-layout-switch-session");
        button.firstElementChild?.setAttribute("data-testid", "mini-chat-layout-title");
      } else if (label === t("miniChat.actions.pinAria") || label === t("miniChat.actions.unpinAria")) button.setAttribute("data-testid", "mini-chat-layout-pin");
      else if (label === t("miniChat.actions.openMainAria")) button.setAttribute("data-testid", "mini-chat-layout-main");
    }
    header?.querySelector(`[aria-label="${t("contextUsage.aria.label")}"]`)?.setAttribute("data-testid", "mini-chat-layout-usage");
  };
  return (
    <>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ maxWidth: 520, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {miniChatLayoutStates.map((item) => <Button key={item.id} variant="outline" size="sm" data-testid={`mini-chat-case-${item.id}`} onClick={() => {
            applyState(item, draft);
            setState(item);
          }}>{item.id}</Button>)}
        </div>
        <div data-testid="mini-chat-layout-frame" dir={state.direction} style={{ width: state.width, height: miniChatHeight }}>
          {ready ? <FixtureLayout key={state.id} state={state} /> : null}
        </div>
      </div>
    </>
  );
}

export function MiniChatLayoutFixture() {
  return (
    <LogoProviders><TooltipProvider><RuntimeAPIContext.Provider value={runtime}>
      <SyncProvider sdk={sdk} directory={miniChatDirectory}><Fixtures /></SyncProvider>
    </RuntimeAPIContext.Provider></TooltipProvider></LogoProviders>
  );
}

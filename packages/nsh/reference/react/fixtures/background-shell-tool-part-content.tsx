import * as React from "react";
import { OpenCode } from "@opencode/client";

import { stopForegroundShell } from "@/components/chat/message/parts/foregroundShellStop";
import { BackgroundShellToolPartContent } from "@/components/chat/message/parts/toolRow/BackgroundShellToolPartContent";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { applyBackgroundShellEvents, useBackgroundShellsStore } from "@/sync/background-shells";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { DIRECTORY, LIVE, running, SESSION, shellPart, shellState, stoppedMessages, UNIT } from "../../../src/ui/background-shell-tool-part-content.states";
import { Tag, Tagger } from "./tag";

const state = shellState(new URLSearchParams(location.search).get("unit"));

function Row() {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(state.expanded === true);
  const [part] = React.useState(() => shellPart(state.running && !state.messages?.length ? Date.now() : undefined));
  const tag = React.useCallback((root: HTMLElement) => {
    const row = root.querySelector(`[data-testid="${UNIT}"]`);
    const header = row?.querySelector('[role="button"]');
    header?.setAttribute("data-testid", `${UNIT}-header`);
    const stop = [...(header?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === t("chat.toolPart.background.stop"));
    stop?.setAttribute("data-testid", `${UNIT}-stop`);
  }, [t]);
  return (
    <div className="bg-background" style={{ width: state.width ?? 600, minHeight: 100 }} dir={state.locale === "ar" ? "rtl" : "ltr"}>
      <Tagger apply={tag} />
      <Tag id={UNIT}>
        <BackgroundShellToolPartContent shellID={running.id} part={part} isExpanded={expanded} isMobile={false} animateTailText={false}
          onToggle={() => setExpanded((previous) => !previous)} />
      </Tag>
      {state.stopFails ? <Toaster /> : null}
    </div>
  );
}

export function BackgroundShellToolPartContentFixture() {
  const [ready, setReady] = React.useState(false);
  const [apis] = React.useState(createWebAPIs);
  const [runtime] = React.useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = UNIT;
    const sdk = OpenCode.make({ baseUrl: "https://background-shell-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
    const messageLoader = new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => { throw new Error("Fixture does not load messages"); } }, runtimeKey });
    return { runtimeKey, sdk, childStores, messageLoader, directory: DIRECTORY, currentDirectory: { get: () => DIRECTORY, subscribe: () => () => undefined } };
  });
  React.useLayoutEffect(() => {
    const previousDirectory = useDirectoryStore.getState().currentDirectory;
    const previousShells = useBackgroundShellsStore.getState();
    const originalRead = opencodeClient.readShellOutput;
    const originalStop = opencodeClient.stopBackgroundShells;
    const originalBackground = opencodeClient.backgroundSessionWork;
    const store = runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ message: { [SESSION]: [...(state.messages ?? [])] } });
    useDirectoryStore.setState({ currentDirectory: DIRECTORY });
    useBackgroundShellsStore.setState({ byId: state.running ? new Map([[running.id, running]]) : new Map() });
    opencodeClient.readShellOutput = async (_shellID, _directory, cursor) => {
      const output = state.liveOutput ?? (state.expanded ? "" : LIVE);
      return { output: cursor === undefined ? output : "", cursor: output.length, skipped: false };
    };
    opencodeClient.stopBackgroundShells = async () => {
      if (state.stopFails) throw new Error("Fixture stop failed");
      if (state.stopPending) return new Promise<void>(() => undefined);
      if (state.foregroundStop) return;
      useBackgroundShellsStore.setState({ byId: new Map() });
      store.setState({ message: { [SESSION]: stoppedMessages } });
    };
    if (state.foregroundStop) {
      opencodeClient.backgroundSessionWork = async () => {
        applyBackgroundShellEvents(running.directory, [{
          type: "message.tool.transition",
          properties: { sessionID: SESSION, messageID: "msg_shell_fixture", partID: "prt_shell_fixture", transition: { kind: "success", output: "", metadata: { status: "running", shellID: running.id }, executed: true, end: 2_000 } },
        }]);
      };
      void stopForegroundShell({ sessionID: SESSION, sessionDirectory: DIRECTORY, shell: { shellID: running.id, shellDirectory: running.directory, command: running.command } });
    }
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      opencodeClient.readShellOutput = originalRead;
      opencodeClient.stopBackgroundShells = originalStop;
      opencodeClient.backgroundSessionWork = originalBackground;
      useDirectoryStore.setState({ currentDirectory: previousDirectory });
      useBackgroundShellsStore.setState(previousShells);
      runtime.messageLoader.dispose();
      runtime.childStores.disposeAll();
    };
  }, [runtime]);
  return ready ? (
    <RuntimeAPIContext.Provider value={apis}><SyncContext.Provider value={runtime}><SyncRuntimeContext.Provider value={runtime}>
      <ThemeSystemProvider><I18nProvider><TooltipProvider><Row /></TooltipProvider></I18nProvider></ThemeSystemProvider>
    </SyncRuntimeContext.Provider></SyncContext.Provider></RuntimeAPIContext.Provider>
  ) : null;
}

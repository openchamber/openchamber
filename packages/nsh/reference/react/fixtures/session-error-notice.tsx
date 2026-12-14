import { useLayoutEffect, useState } from "react";

import { SessionErrorNotice } from "@/components/chat/SessionErrorNotice";
import { DiagnosticDialogAvailableContext } from "@/lib/diagnostics/dialog-availability";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message } from "@/lib/opencode/model";
import { ChildStoreManager } from "@/sync/child-store";
import { useNotificationStore } from "@/sync/notification-store";
import { setActionRefs } from "@/sync/session-actions";
import { SessionMessageLoader, setImperativeSessionMessageLoader } from "@/sync/session-message-loader";
import { setSyncRefs } from "@/sync/sync-refs";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionErrorNoticeLayout, sessionErrorNoticeStates } from "../../../src/ui/session-error-notice.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const selected = params.get("case");
const states = selected ? sessionErrorNoticeStates.filter(({ id }) => id === selected) : sessionErrorNoticeStates;

function tag(root: HTMLElement) {
  for (const { id } of states) {
    const notice = root.querySelector(`[data-testid="${id}-frame"] [role="status"]`);
    notice?.setAttribute("data-testid", id);
    notice?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    notice?.querySelector(":scope > div > span")?.setAttribute("data-testid", `${id}-title`);
    notice?.querySelector(".break-words")?.setAttribute("data-testid", `${id}-detail`);
    notice?.querySelector("button:not([aria-expanded])")?.setAttribute("data-testid", `${id}-status`);
    notice?.querySelector("button[aria-controls]")?.setAttribute("data-testid", `${id}-error-toggle`);
    notice?.querySelector("div.overlay-scrollbar-target")?.setAttribute("data-testid", `${id}-error-viewport`);
    const response = notice?.querySelector("button[aria-expanded]:not([aria-controls])");
    response?.setAttribute("data-testid", `${id}-response-trigger`);
    response?.parentElement?.setAttribute("data-testid", `${id}-response`);
    const body = response?.parentElement?.querySelector("pre");
    body?.setAttribute("data-testid", `${id}-response-body`);
    body?.parentElement?.setAttribute("data-testid", `${id}-response-frame`);
  }
}

function createSync() {
  const childStores = new ChildStoreManager();
  const directory = "/session-error-notice";
  const runtimeKey = "reference:session-error-notice";
  const sdk = opencodeClient.getSdkClient();
  const store = childStores.ensureChild(directory, { bootstrap: false });
  const initial = store.getState();
  const transcripts = Object.assign({}, initial.message, ...states.map(({ props }) => props.directoryHistory?.message));
  if (params.get("timed") === "true" && transcripts.unanswered) {
    const fresh: Message = { id: "fresh-prompt", sessionID: "unanswered", role: "user", time: { created: Date.now() } };
    transcripts.unanswered = [fresh];
  }
  store.setState({
    status: "complete",
    sessionStatusReady: true,
    sessionStatusInvalidated: Object.fromEntries(sessionErrorNoticeStates
      .filter(({ props }) => !props.statusSnapshotReady)
      .map(({ props }) => [props.sessionId, true as const])),
    session_status: Object.fromEntries(sessionErrorNoticeStates.flatMap(({ props }) =>
      props.status ? [[props.sessionId, props.status]] : [],
    )),
    session: states.flatMap(({ props }) => props.directoryHistory?.session ?? []),
    message: transcripts,
    part: Object.assign({}, initial.part, ...states.map(({ props }) => props.directoryHistory?.part)),
  });
  const reads = new Map<string, number>();
  const messageLoader = new SessionMessageLoader(childStores, {
    runtimeKey,
    sdk: {
      getSessionMessages: async (id) => {
        if (params.get("noReader") === "true") return new Promise(() => undefined);
        if (params.get("offline") === "true") throw new Error("offline");
        const count = (reads.get(id) ?? 0) + 1;
        reads.set(id, count);
        const messages: Message[] = [...(transcripts[id] ?? [])];
        if (params.get("recover") === "true" && count >= 2) messages.push({
          id: `${id}-recovered`, role: "assistant", sessionID: id, time: { created: Date.now() }, agent: "build", modelID: "model", providerID: "provider",
          cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        });
        return { items: messages.reverse().map((info) => ({ info, parts: [] })), cursor: {} };
      },
    },
  });
  return { childStores, directory, runtimeKey, sdk, currentDirectory: { get: () => directory, subscribe: () => () => undefined }, messageLoader };
}

export function SessionErrorNoticeFixture() {
  const [sync] = useState(createSync);
  const { width, gap, padding } = sessionErrorNoticeLayout;
  useLayoutEffect(() => {
    const previous = useNotificationStore.getState().list;
    useNotificationStore.setState({
      list: sessionErrorNoticeStates.flatMap(({ props }) => props.latestError ? [{ ...props.latestError, session: props.sessionId }] : []),
    });
    setSyncRefs(sync.sdk, sync.childStores, sync.directory);
    setActionRefs(sync.childStores, sync.currentDirectory.get);
    setImperativeSessionMessageLoader(sync.messageLoader);
    return () => {
      useNotificationStore.setState({ list: previous });
      setImperativeSessionMessageLoader(null);
      sync.messageLoader.dispose();
    };
  }, [sync]);

  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${selected ? 1 : 2}, ${width}px)`, alignItems: "start", gap, padding }}>
            {states.map(({ id, width: frameWidth, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width: frameWidth }}>
                <DiagnosticDialogAvailableContext.Provider value={props.diagnosticDialogAvailable ?? false}>
                  <SessionErrorNotice sessionId={props.sessionId} directory={props.directory} />
                </DiagnosticDialogAvailableContext.Provider>
              </div>
            ))}
          </div>
          <Tagger apply={tag} />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}

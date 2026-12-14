import { useLayoutEffect, useState } from "react";

import { SessionDoneHintRow } from "@/components/chat/SessionDoneHintRow";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { answerOperatorChildrenDoneQuestion, getOperatorChildrenDoneQuestion, subscribeOperatorChildrenDoneQuestion } from "@/sync/operator-children-done";
import { setActionRefs } from "@/sync/session-actions";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { DONE_HINT_LOCALE, doneHintFixtureSettings, doneHintFixtureStates } from "../../../src/ui/session-done-hint-row.states";

function tag(states: ReturnType<typeof doneHintFixtureStates>) {
  for (const { id } of states) {
    const row = document.querySelector(`[data-testid="${id}-frame"] > div`);
    row?.setAttribute("data-testid", id);
    row?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    row?.querySelector(":scope > span.truncate")?.setAttribute("data-testid", `${id}-text`);
    row?.querySelector("button")?.setAttribute("data-testid", `${id}-action`);
    const trigger = row?.querySelector('[data-slot="tooltip-trigger"]');
    trigger?.setAttribute("data-testid", `${id}-trigger`);
    if (trigger?.hasAttribute("data-popup-open")) {
      document.querySelector('[data-slot="tooltip-content"][data-open]')?.setAttribute("data-testid", `${id}-tooltip`);
    }
  }
}

export function SessionDoneHintRowFixture() {
  const params = new URLSearchParams(location.search);
  const [states] = useState(() => doneHintFixtureStates(params.get("state")));
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const directory = "/done-hint-fixture";
    const store = childStores.ensureChild(directory, { bootstrap: false });
    store.setState({
      status: "complete",
      session: states.flatMap(({ props }) => props.session ? [props.session] : []),
      session_status: Object.fromEntries(states.flatMap(({ props }) =>
        props.sessionId && props.status ? [[props.sessionId, props.status]] : [])),
    });
    const runtimeKey = "reference:session-done-hint-row";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  const touch = params.get("touch") === "1";
  const result = params.get("result");

  useLayoutEffect(() => {
    const { sessionWorkEnabled, sessionDoneHintEnabled } = useUIStore.getState();
    const { locale, dictionary, loadingLocale } = useI18nStore.getState();
    const { session } = sync.childStores.getState(sync.currentDirectory.get()) ?? { session: [] };
    const globalSessions = useGlobalSessionsStore.getState();
    const liveStatus = useGlobalSessionStatusStore.getState().statusById;
    const request = window.fetch;
    const bodyDirection = document.body.dir;
    const hadMobilePointer = document.documentElement.classList.contains("mobile-pointer");
    const metadataRequests = new Map(states.map(({ id, props }) => [
      `/api/openchamber/sessions/${encodeURIComponent(id)}/metadata`, props,
    ]));
    const pendingRequest = new AbortController();
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const props = url.origin === location.origin ? metadataRequests.get(url.pathname) : undefined;
      if (!props || (init?.method ?? "GET") !== "POST") return request(input, init);
      if (props.pending || result === "hold") {
        return new Promise<Response>((resolve) => {
          pendingRequest.signal.addEventListener("abort", () => resolve(new Response(null, { status: 503 })), { once: true });
        });
      }
      if (result === "error") return Promise.resolve(new Response(null, { status: 503 }));
      return Promise.resolve(Response.json({ metadata: { openchamber: { work: { state: "done", doneAt: 3 } } } }));
    };
    document.body.dir = "ltr";
    document.documentElement.classList.toggle("mobile-pointer", touch);
    useI18nStore.setState({ locale: DONE_HINT_LOCALE, dictionary: arabic, loadingLocale: null });
    useUIStore.setState(doneHintFixtureSettings(states));
    globalSessions.applySnapshot(session, []);
    setActionRefs(sync.childStores, sync.currentDirectory.get);
    const baseSession = session.find(({ id }) => id === "session-done-hint-row-base");
    let stopAnswering: (() => void) | undefined;
    if (result === "cancel" && baseSession) {
      const { id: parentID, directory } = baseSession;
      const id = `${parentID}-child`;
      globalSessions.upsertSession({
        ...baseSession, id, parentID,
        metadata: { openchamber: { kind: "operator-child", parentID } },
      });
      replaceGlobalSessionStatusById(new Map([[id, { status: { type: "busy" }, directory }]]));
      stopAnswering = subscribeOperatorChildrenDoneQuestion(() => {
        if (getOperatorChildrenDoneQuestion()) answerOperatorChildrenDoneQuestion("cancel");
      });
    }
    tag(states);
    const observer = new MutationObserver(() => tag(states));
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    const pending = states.find(({ props }) => props.pending);
    if (pending) {
      document.querySelector<HTMLButtonElement>(`[data-testid="${pending.id}-action"]`)?.click();
    }
    return () => {
      observer.disconnect();
      window.fetch = request;
      document.body.dir = bodyDirection;
      document.documentElement.classList.toggle("mobile-pointer", hadMobilePointer);
      useI18nStore.setState({ locale, dictionary, loadingLocale });
      useUIStore.setState({ sessionWorkEnabled, sessionDoneHintEnabled });
      stopAnswering?.();
      if (stopAnswering) replaceGlobalSessionStatusById(liveStatus);
      globalSessions.applySnapshot(globalSessions.activeSessions, globalSessions.archivedSessions, globalSessions.status);
      pendingRequest.abort();
      sync.messageLoader.dispose();
      sync.childStores.disposeAll();
    };
  }, [result, states, sync, touch]);

  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: `48px ${touch ? 16 : 112}px 16px` }}>
            {states.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <SessionDoneHintRow sessionId={props.sessionId} directory={props.directory} />
              </div>
            ))}
          </div>
          <Toaster />
        </TooltipProvider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}

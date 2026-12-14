import { useLayoutEffect, useState } from "react";

import { SessionSuggestionChip } from "@/components/chat/SessionSuggestionChip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { setActionRefs } from "@/sync/session-actions";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionSuggestionChipStates } from "../../../src/ui/session-suggestion-chip.states";
import type { SessionSuggestionChipState } from "../../../src/ui/session-suggestion-chip.states";
import { Tag } from "./tag";

const directory = "/suggestion-fixture";

function createRuntime() {
  const childStores = new ChildStoreManager();
  const sdk = opencodeClient.getSdkClient();
  const runtimeKey = "suggestion-fixture";
  childStores.ensureChild(directory, { bootstrap: false }).setState({
    session: sessionSuggestionChipStates.flatMap(({ id, suggestion, hasSession }): Session[] =>
      hasSession === false ? [] : [{
        id,
        directory,
        projectID: "suggestion-fixture",
        title: id,
        time: { created: 1, updated: 1 },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        metadata: { openchamber: { assist: { suggestion, forMessageID: "message", generatedAt: 1 } } },
      }]
    ),
  });
  return {
    childStores,
    sdk,
    runtimeKey,
    currentDirectory: { get: () => directory, subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk, runtimeKey }),
  };
}

function SuggestionFrame({ state }: { state: SessionSuggestionChipState }) {
  const { id, width, direction, hasSession } = state;
  const [hidden, setHidden] = useState(state.hidden ?? false);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <Tag id={id}>
        <SessionSuggestionChip
          sessionId={hasSession === false ? null : id}
          directory={directory}
          hidden={hidden}
          onApply={() => setHidden(true)}
        />
      </Tag>
    </div>
  );
}

function TagSuggestionControls() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;

    const tag = () => {
      for (const { id } of sessionSuggestionChipStates) {
        const row = root.querySelector(`[data-testid="${id}"]`);
        const buttons = row?.querySelectorAll("button");
        for (const [index, action] of ["apply", "dismiss"].entries()) {
          const button = buttons?.[index];
          if (!button) continue;
          const controlID = `${id}-${action}`;
          button.dataset.testid = controlID;
          const popup = document.getElementById(button.getAttribute("aria-describedby") ?? "");
          if (!popup) continue;
          popup.dataset.testid = `${controlID}-tooltip`;
          const portal = [...document.body.children].find((child) => child !== root && child.contains(popup));
          if (portal) root.append(portal);
        }
      }
    };

    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function SessionSuggestionChipFixture() {
  const [runtime] = useState(createRuntime);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const originalGetSession = opencodeClient.getSession;
    const originalEnabled = useUIStore.getState().sessionSuggestionEnabled;
    const rejected = new Set(sessionSuggestionChipStates.filter((state) => state.rejectDismissal).map((state) => state.id));
    const directoryStore = runtime.childStores.ensureChild(directory, { bootstrap: false });

    setActionRefs(runtime.childStores, runtime.currentDirectory.get);
    useUIStore.setState({ sessionSuggestionEnabled: true });
    opencodeClient.getSession = async (id) => {
      const session = directoryStore.getState().session.find((entry) => entry.id === id);
      if (!session) throw new Error("Missing fixture session");
      return session;
    };
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const id = /^\/api\/openchamber\/sessions\/(session-suggestion-chip-[\w-]+)\/metadata$/.exec(new URL(request.url).pathname)?.[1];
      if (request.method !== "POST" || !id) return originalFetch(input, init);
      const body = await request.json();
      if (body.patch?.openchamber?.assist?.suggestion !== null) return new Response(null, { status: 400 });
      if (rejected.delete(id)) {
        await new Promise<void>((resolve) => setTimeout(resolve, 1000));
        return new Response(null, { status: 500 });
      }
      return Response.json({ metadata: { openchamber: { assist: { forMessageID: "message", generatedAt: 1 } } } });
    };
    setReady(true);

    return () => {
      window.fetch = originalFetch;
      opencodeClient.getSession = originalGetSession;
      useUIStore.setState({ sessionSuggestionEnabled: originalEnabled });
    };
  }, [runtime]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <SyncRuntimeContext.Provider value={runtime}>
          <div className="flex flex-col items-start gap-3 bg-background p-12 text-foreground antialiased">
            {ready ? sessionSuggestionChipStates.map((state) => <SuggestionFrame key={state.id} state={state} />) : null}
            {ready ? <TagSuggestionControls /> : null}
          </div>
        </SyncRuntimeContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}

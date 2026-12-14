import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { ReturnToParentButton } from "@/components/chat/column/ReturnToParentButton";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  returnToParentButtonDirectory,
  returnToParentButtonFrameHeight,
  returnToParentButtonStates,
  returnToParentButtonUnit,
} from "../../../src/ui/return-to-parent-button.states";
import { Tag } from "./tag";

const makeSession = (id: string, directory: string, title: string, parentID?: string): Session => ({
  id, directory, title, parentID, projectID: "test-project", time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const lifecycle = new URLSearchParams(location.search).get("case") === "return-to-parent-button-lifecycle";

function FixtureFrames() {
  const i18n = useI18n();
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = `reference:${returnToParentButtonUnit}`;
    const directory = returnToParentButtonDirectory;
    const sessions = returnToParentButtonStates.flatMap(({ props }) => {
      if (!props.sessionId) return [];
      const { parentSession } = props;
      const child = makeSession(props.sessionId, directory, props.sessionId, parentSession?.id);
      return parentSession ? [child, makeSession(parentSession.id, parentSession.directory, parentSession.title)] : [child];
    });
    childStores.ensureChild(directory, { bootstrap: false }).setState({
      session: sessions.sort((left, right) => left.id.localeCompare(right.id)),
      status: "complete",
    });
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    const observer = new MutationObserver(() => {
      const trigger = root?.querySelector('[data-slot="tooltip-trigger"][data-popup-open][data-testid]');
      const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
      const id = trigger?.getAttribute("data-testid");
      if (id) popup?.setAttribute("data-testid", `${id}-tooltip`);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    return () => {
      observer.disconnect();
      sync.messageLoader.dispose();
      sync.childStores.disposeAll();
    };
  }, [sync]);

  return (
    <I18nContext.Provider value={{ ...i18n, locale: "fr", t: (key, params) => formatMessage(french, key, params) }}>
      <SyncRuntimeContext.Provider value={sync}>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {returnToParentButtonStates.filter(({ id }) => !lifecycle || id === "return-to-parent-button-base").map((state) => <Frame key={state.id} {...state} />)}
          </div>
        </TooltipProvider>
      </SyncRuntimeContext.Provider>
    </I18nContext.Provider>
  );
}

function Frame(state: (typeof returnToParentButtonStates)[number]) {
  const { id, width, direction, props } = state;
  const [sessionId, setSessionId] = useState(props.sessionId);
  const [hidden, setHidden] = useState(props.hidden);
  const back = useRef<(() => void) | null>(null);
  const register = useCallback((handler: (() => void) | null) => { back.current = handler; }, []);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width, height: returnToParentButtonFrameHeight }} onKeyDown={(event) => {
      if (event.key === "F2") back.current?.();
    }}>
      <Tag id={id}>
        <ReturnToParentButton
          sessionId={sessionId}
          directory={props.directory}
          hidden={hidden}
          openSession={setSessionId}
          registerParentSessionBack={register}
        />
      </Tag>
      {lifecycle ? (
        <div className="absolute bottom-0 end-3 flex gap-2">
          <Button data-testid={`${id}-toggle`} size="xs" onClick={() => setHidden(!hidden)}>Toggle return control</Button>
          <Button data-testid={`${id}-back`} size="xs" onClick={() => back.current?.()}>Host back</Button>
        </div>
      ) : null}
    </div>
  );
}

export function ReturnToParentButtonFixture() {
  return <I18nProvider><FixtureFrames /></I18nProvider>;
}

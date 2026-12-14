import { useLayoutEffect, useState } from "react";

import { PromptOriginLink } from "@/components/chat/message/body/PromptOriginLink";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { dict as ja } from "@/lib/i18n/messages/ja";
import { dict as tr } from "@/lib/i18n/messages/tr";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { promptOriginLinkFixtureLocale, promptOriginLinkStates } from "../../../src/ui/prompt-origin-link.states";
import { Tagger } from "./tag";

const dictionaries = { ar, en, ja, tr };
const directory = "/prompt-origin";
const runtimeKey = "prompt-origin-link";

function createRuntime() {
  const childStores = new ChildStoreManager();
  const sessions = promptOriginLinkStates.flatMap<Session>(({ origin, sessionTitle }) =>
    sessionTitle === undefined ? [] : [{
      id: origin.sessionID,
      projectID: "fixture",
      directory,
      title: sessionTitle,
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    }]);
  childStores.ensureChild(directory, { bootstrap: false }).setState({ session: sessions });
  return {
    childStores,
    sdk: opencodeClient.getSdkClient(),
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    runtimeKey,
    currentDirectory: { get: () => directory, subscribe: () => () => {} },
  };
}

function tag(root: HTMLElement) {
  for (const { id } of promptOriginLinkStates) {
    const button = root.querySelector(`[data-testid="${id}-frame"] button`);
    button?.setAttribute("data-testid", id);
    button?.previousElementSibling?.setAttribute("data-testid", `${id}-before`);
    button?.nextElementSibling?.setAttribute("data-testid", `${id}-after`);
  }
}

export function PromptOriginLinkFixture() {
  const [runtime] = useState(createRuntime);
  const [openedSession, setOpenedSession] = useState<string | null>(null);
  useLayoutEffect(() => {
    const locale = promptOriginLinkFixtureLocale(new URLSearchParams(location.search).get("locale") ?? undefined);
    const previousI18n = useI18nStore.getState();
    const previousSessions = useGlobalSessionsStore.getState();
    const { currentSessionId, setCurrentSession } = useSessionUIStore.getState();
    useI18nStore.setState({ locale, dictionary: dictionaries[locale] });
    useGlobalSessionsStore.setState({ hasLoaded: true, status: "ready" });
    useSessionUIStore.setState({
      currentSessionId: null,
      setCurrentSession: async (id) => { setOpenedSession(id); },
    });
    return () => {
      useI18nStore.setState(previousI18n);
      useGlobalSessionsStore.setState(previousSessions);
      useSessionUIStore.setState({ currentSessionId, setCurrentSession });
      runtime.messageLoader.dispose();
      runtime.childStores.disposeAll();
    };
  }, [runtime]);

  return (
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nProvider>
        <Tagger apply={tag} />
        <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
          {promptOriginLinkStates.map(({ id, width, direction, origin }) => (
            <div
              key={id}
              dir={direction}
              data-testid={`${id}-frame`}
              className="flex min-w-0 items-center justify-end typography-micro text-muted-foreground"
              style={{ width }}
            >
              <PromptOriginLink origin={origin} />
            </div>
          ))}
          {openedSession ? <div data-testid={`prompt-origin-link-opened-${openedSession}`} className="size-1 bg-foreground" /> : null}
        </div>
      </I18nProvider>
    </SyncRuntimeContext.Provider>
  );
}

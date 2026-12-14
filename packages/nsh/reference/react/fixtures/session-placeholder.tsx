import { useLayoutEffect, useState } from "react";

import { resolveSessionPlaceholder } from "@/components/chat/column/sessionPlaceholder";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as hebrew } from "@/lib/i18n/messages/he";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { placeholderInput, sessionPlaceholderStates, stoppedSpace } from "../../../src/ui/session-placeholder.states";
import type { SessionPlaceholderState } from "../../../src/ui/session-placeholder.states";
import { Tag, Tagger } from "./tag";

function ReferenceCase({ state }: { state: SessionPlaceholderState }) {
  const { t } = useI18n();
  const auth = useAuthSessionStore((store) => store.state);
  const [retried, setRetried] = useState(false);
  const [spaceRequested, setSpaceRequested] = useState(false);
  const id = `session-placeholder-${state.id}`;
  const request = retried ? "Retry requested"
    : state.id === "error-auth" && auth === "reauthenticating" ? "Reauthentication requested"
    : spaceRequested ? "Space start requested" : "";
  const tag = (root: HTMLElement) => {
    const content = root.querySelector(`[data-testid="${id}-${state.branch}"]`);
    if (state.branch === "error") {
      const paragraphs = content?.querySelectorAll("p");
      content?.querySelector("div > div")?.firstElementChild?.setAttribute("data-testid", `${id}-icon`);
      paragraphs?.[0]?.setAttribute("data-testid", `${id}-title`);
      paragraphs?.[1]?.setAttribute("data-testid", `${id}-description`);
      content?.querySelector("button")?.setAttribute("data-testid", `${id}-${state.values.authSessionExpired ? "login" : "retry"}`);
    }
    if (state.branch === "space") content?.querySelector("button")?.setAttribute("data-testid", `${id}-space-start`);
  };
  useLayoutEffect(() => {
    if (state.branch !== "space") return;
    const previous = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      if (url.pathname === `/api/openchamber/spaces/${stoppedSpace.id}/start`) {
        setSpaceRequested(true);
        return Promise.resolve(Response.json(stoppedSpace));
      }
      return previous(input, init);
    };
    return () => { window.fetch = previous; };
  }, [state.branch]);
  return (
    <div
      data-testid={`${id}-frame`}
      dir={state.rtl ? "rtl" : "ltr"}
      className="relative flex flex-col"
      style={{ width: state.width ?? 288, height: 200 }}
    >
      <Tag id={`${id}-${state.branch}`}>
        {resolveSessionPlaceholder({
          ...placeholderInput,
          ...state.values,
          t: state.rtl ? (key, params) => {
            switch (key) {
              case "chat.container.sessionLoadError.title":
              case "chat.container.sessionLoadError.authDescription":
              case "sessionAuth.expired.loginAction":
                return hebrew[key];
              default:
                return t(key, params);
            }
          } : t,
          retrySessionLoad: () => setRetried(true),
        })}
      </Tag>
      {request ? <span data-testid={`${id}-result`} className="absolute bottom-0 start-0">{request}</span> : null}
      <Tagger apply={tag} />
    </div>
  );
}

export function SessionPlaceholderFixture() {
  useState(() => {
    useAuthSessionStore.getState().markExpired();
    useSpacesStore.setState({ journey: new Map([[stoppedSpace.id, stoppedSpace]]), actions: new Map() });
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, target: "chat", lead: false } }));
    return null;
  });
  return (
    <I18nProvider>
      <div className="flex w-[1232px] flex-wrap items-start gap-3 bg-background p-4">
        {sessionPlaceholderStates.map((state) => <ReferenceCase key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}

import { useLayoutEffect, useRef, useState } from "react";

import { ChatErrorBoundary, ChatErrorBoundaryView } from "@/components/chat/ChatErrorBoundary";
import { Button } from "@/components/ui/button";
import { I18nProvider } from "@/lib/i18n";

import { baseId, chatErrorBoundaryStates, sessionActions } from "../../../src/ui/chat-error-boundary.states";

type Frame = (typeof chatErrorBoundaryStates)[number];

function ThrowChat({ error }: { error: string | false }): never {
  if (error === false) throw false;
  throw new Error(error);
}

function SessionChat({ sessionId, broken }: { sessionId: string; broken: boolean }) {
  const [count, setCount] = useState(0);
  if (broken) throw new Error(`Failed ${sessionId}`);
  return (
    <div>
      <Button data-testid={`${baseId}-chat`} size="sm" variant="outline" onClick={() => setCount((value) => value + 1)}>
        {`Chat ${sessionId}: ${count}`}
      </Button>
    </div>
  );
}

function InteractiveChat() {
  const [session, setSession] = useState({ sessionId: "A", broken: true });
  return (
    <>
      <ChatErrorBoundary sessionId={session.sessionId}>
        <SessionChat {...session} />
      </ChatErrorBoundary>
      <div className="absolute top-0 end-0 flex gap-1">
        {sessionActions.map(({ id, label, sessionId, broken }) => (
          <Button key={id} data-testid={id} size="sm" variant="outline" onClick={() => setSession({ sessionId, broken })}>
            {label}
          </Button>
        ))}
      </div>
    </>
  );
}

function StateFrame({ state }: { state: Frame }) {
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root || state.error === undefined) return;
    let previousDetails: HTMLDetailsElement | null = null;
    const tag = () => {
      const card = root.querySelector('[data-slot="card"]');
      if (!card) return;
      card.setAttribute("data-testid", state.id);
      card.querySelector('[data-slot="card-title"]')?.setAttribute("data-testid", `${state.id}-title`);
      const content = card.querySelector('[data-slot="card-content"]');
      content?.querySelector("p")?.setAttribute("data-testid", `${state.id}-description`);
      content?.querySelector("p + div.text-xs")?.setAttribute("data-testid", `${state.id}-session`);
      content?.lastElementChild?.setAttribute("data-testid", `${state.id}-hint`);
      content?.querySelector("button")?.setAttribute("data-testid", `${state.id}-reset`);
      const details = content?.querySelector("details") ?? null;
      if (!details) return;
      if (details !== previousDetails) {
        previousDetails = details;
        if (state.detailsOpen) details.open = true;
      }
      details.setAttribute("data-testid", `${state.id}-details`);
      details.querySelector("summary")?.setAttribute("data-testid", `${state.id}-details-summary`);
      const trace = details.querySelector("pre");
      if (details.open) trace?.setAttribute("data-testid", `${state.id}-details-trace`);
      else trace?.removeAttribute("data-testid");
    };
    const observer = new MutationObserver(tag);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    tag();
    return () => observer.disconnect();
  }, [state]);

  const child = state.error === undefined
    ? (state.content ? <div data-testid={state.id}>{state.content}</div> : null)
    : <ThrowChat error={state.error} />;

  return (
    <div
      ref={frame}
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      className="relative shrink-0"
      style={{ width: state.width }}
    >
      {state.interactive ? <InteractiveChat /> : state.texts ? (
        <ChatErrorBoundaryView sessionId={state.sessionId} texts={state.texts}>{child}</ChatErrorBoundaryView>
      ) : (
        <ChatErrorBoundary sessionId={state.sessionId}>{child}</ChatErrorBoundary>
      )}
    </div>
  );
}

export function ChatErrorBoundaryFixture() {
  return (
    <I18nProvider>
      <div className="relative">
        {[false, true].map((failed) => (
          <div className={`flex items-start gap-2 ${failed ? "" : "absolute bottom-0 start-0"}`} key={String(failed)}>
            {chatErrorBoundaryStates.filter((state) => (state.error !== undefined) === failed).map((state) => (
              <StateFrame key={state.id} state={state} />
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

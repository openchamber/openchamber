import * as React from "react";

import { ChatSearchBar } from "@/components/chat/search/ChatSearchBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { chatSearchBarStates, searchFixtureAnswer } from "../../../src/ui/chat-search-bar.states";
import type { ChatSearchBarState } from "../../../src/ui/chat-search-bar.states";

function SearchExample({ state }: { state: ChatSearchBarState }) {
  const { id, width, direction, query } = state;
  const frame = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(true);
  const [scrollNode, setScrollNode] = React.useState<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const input = frame.current?.querySelector("input");
    if (!input || !query) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, [query]);

  return (
    <div ref={frame} data-search-case={id} dir={direction} style={{ width }}>
      {open ? <ChatSearchBar sessionId={id} focusRequest={0} scrollNode={scrollNode} onTakeViewport={() => {}} onClose={() => setOpen(false)} /> : null}
      {(query === "quokka" || query === "unique") && open ? (
        <div ref={setScrollNode} aria-hidden="true" style={{ position: "fixed", insetInlineStart: -2000, width: 200, height: 100, overflowY: "auto", visibility: "hidden" }}>
          <div data-message-id={`${query}-message`}>
            <div data-markdown-content="">
              {Array.from({ length: query === "quokka" ? 4 : 1 }, (_, index) => (
                <p key={index} style={{ marginBlock: 80 }}>{query}</p>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function tagFixture() {
  const fixture = document.getElementById("fixture");
  if (!fixture) return;
  const tooltips = [...document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"][data-open]')];
  for (const { id } of chatSearchBarStates) {
    const frame = fixture.querySelector(`[data-search-case="${id}"]`);
    frame?.setAttribute("data-testid", `${id}-frame`);
    const bar = frame?.querySelector('[role="search"]');
    if (!bar) continue;
    bar.setAttribute("data-testid", id);
    bar.querySelector("input")?.setAttribute("data-testid", `${id}-query`);
    const status = bar.querySelector('[role="status"]');
    if (status?.textContent) status.setAttribute("data-testid", `${id}-status`);
    else status?.removeAttribute("data-testid");

    const names = ["previous", "next", "close"];
    bar.querySelectorAll("button").forEach((button, index) => {
      button.setAttribute("data-testid", `${id}-${names[index]}`);
      if (!button.closest('[data-slot="tooltip-trigger"][data-popup-open]')) return;
      const tooltip = tooltips.find((popup) => popup.textContent === button.getAttribute("aria-label"));
      if (!tooltip) return;
      tooltip.setAttribute("data-testid", `${id}-${names[index]}-tooltip`);
      let portal = tooltip;
      while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
        portal = portal.parentElement;
      }
      if (portal.parentElement === document.body && portal !== fixture) fixture.append(portal);
    });
  }
}

export function ChatSearchBarFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: "fr", dictionary: dict });
    const originalFetch = window.fetch;
    const sessions = new Set(chatSearchBarStates.map(({ id }) => id));
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      const sessionId = url.searchParams.get("session") ?? "";
      if (url.pathname !== "/api/openchamber/message-search" || !sessions.has(sessionId)) return originalFetch(input, init);
      const answer = searchFixtureAnswer(url.searchParams.get("q") ?? "");
      if (answer.status === "loading") {
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      }
      if (answer.status === "error") return new Response(null, { status: 500 });
      if (answer.status === "unavailable") return new Response(null, { status: 503 });
      if (answer.status === "too-short") return Response.json({ status: "query-too-short" });
      const hits = answer.hits.map((hit) => ({ ...hit, sessionId, role: "assistant", createdAt: 1, sessionTitle: "", directory: "/", snippet: "" }));
      return Response.json({ status: "ok", hits, next: null, index: null });
    };
    const observer = new MutationObserver(tagFixture);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-open", "data-popup-open"] });
    setReady(true);
    return () => {
      observer.disconnect();
      window.fetch = originalFetch;
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, []);

  return ready ? (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {chatSearchBarStates.map((state) => <SearchExample key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  ) : null;
}

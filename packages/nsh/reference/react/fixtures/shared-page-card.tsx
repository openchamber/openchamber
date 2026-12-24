import * as React from "react";

import { SharedPageCard } from "@/components/chat/sharePages/SharedPageCard";
import { I18nProvider } from "@/lib/i18n";
import type { SharePageGroup } from "@/lib/share-pages/api";

import { sharedPageCardStates, toolPartOf } from "../../../src/ui/shared-page-card.states";
import { Tagger } from "./tag";

const json = (body: SharePageGroup | { error: string }, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const installShareFetch = () => {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), window.location.href);
    const state = sharedPageCardStates.find((entry) => url.pathname.endsWith(`/share-pages/${entry.callId}`));
    if (!state) return original(input, init);
    if (state.load === "loading") return new Promise<Response>(() => undefined);
    if (state.load === "failed") return json({ error: "Could not read the shared page" }, 500);
    if (state.load === "missing") return json({ error: "Not found" }, 404);
    return state.group ? json(state.group) : json({ error: "Not found" }, 404);
  };
};

const tagCards = (root: HTMLElement) => {
  for (const state of sharedPageCardStates) {
    const card = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!card) continue;
    card.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    tag(card.querySelector(":scope > div:first-child > span.truncate"), "title");
    tag(card.querySelector(":scope > ol"), "plan");
    card.querySelectorAll(":scope > ol > li").forEach((item, index) => tag(item, `plan-${index}`));
    tag(card.querySelector(":scope > ul:not(.mt-2\\.5), :scope > p.mt-1"), "summary");
    tag(card.querySelector(":scope > p.line-clamp-6"), "message-text");
    tag(card.querySelector("ul.mt-2\\.5"), "recipients");
    tag(card.querySelector(":scope > p.flex"), "status");
    const field = card.querySelector("textarea");
    tag(field?.closest(".oc-field"), "message");
    tag(field, "message-field");
    for (const button of card.querySelectorAll("button")) {
      const text = button.textContent?.trim();
      if (text === "Open") tag(button, "open");
      if (text === "Send") tag(button, "send");
      if (text === "Retry" && button.closest("p.flex")) tag(button, "reload");
    }
    card.querySelectorAll("ul.mt-2\\.5 > li").forEach((item, index) => {
      const recipient = state.group?.recipients[index];
      if (recipient) tag(item, `recipient-${recipient.recipientId}`);
    });
  }
};

export function SharedPageCardFixture() {
  React.useState(() => {
    installShareFetch();
    return null;
  });
  return (
    <I18nProvider>
      <Tagger apply={tagCards} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sharedPageCardStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <SharedPageCard part={toolPartOf(state)} page={state.page} plainPage={<p>{state.page.title}</p>} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

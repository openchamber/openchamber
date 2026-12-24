import * as React from "react";

import { ReceivedPagePanel } from "@/components/chat/sharePages/received/ReceivedPagePanel";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import type { ReceivedPage } from "@/lib/received-pages/api";

import { receivedPagePanelStates } from "../../../src/ui/received-page-panel.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const json = (body: ReceivedPage | { html: string } | { error: string }, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const installReceivedFetch = () => {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), window.location.href);
    const state = receivedPagePanelStates.find((entry) => url.pathname.includes(`/received-pages/${entry.receivedId}`));
    if (!state) return original(input, init);
    if (url.pathname.endsWith("/document")) return json({ html: state.html });
    if (url.pathname.endsWith("/status")) return new Promise<Response>(() => undefined);
    if (state.load === "loading") return new Promise<Response>(() => undefined);
    if (state.load === "failed") return json({ error: "Could not read the shared page" }, 500);
    if (state.load === "missing" || !state.page) return json({ error: "Not found" }, 404);
    return json(state.page);
  };
};

const tagPanels = (root: HTMLElement) => {
  for (const state of receivedPagePanelStates) {
    const panel = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!panel) continue;
    panel.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    const bar = panel.querySelector(":scope > div.items-center.gap-1\\.5.px-3");
    tag(bar, "bar");
    tag(bar?.querySelector("span[title]") ?? panel.querySelector("p.text-muted-foreground"), "status");
    for (const button of panel.querySelectorAll("button")) {
      const text = button.textContent?.trim();
      const label = button.getAttribute("aria-label");
      if (text === "Try again") tag(button, "retry");
      if (label === "More actions" && getComputedStyle(button).display !== "none") tag(button, "more");
      if (text === "Add to chat" && getComputedStyle(button).display !== "none") tag(button, "add");
    }
  }
};

export function ReceivedPagePanelFixture() {
  React.useState(() => {
    installReceivedFetch();
    return null;
  });
  return (
    <I18nProvider><ThemeSystemProvider>
      <PortalsInFixture />
      <Tagger apply={tagPanels} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {receivedPagePanelStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <ReceivedPagePanel receivedId={state.receivedId} canAddToChat={state.canAddToChat} />
          </div>
        ))}
      </div>
    </ThemeSystemProvider></I18nProvider>
  );
}

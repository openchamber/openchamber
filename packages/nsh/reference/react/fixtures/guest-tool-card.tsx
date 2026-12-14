import { useLayoutEffect, useState } from "react";

import { GuestToolCard } from "@/components/chat/message/parts/GuestToolCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";

import { GUEST_ID, GUEST_TOOL, guestToolCardStates } from "../../../src/ui/guest-tool-card.states";
import { Tagger } from "./tag";

const states = new URLSearchParams(location.search).get("behavior") === "true"
  ? guestToolCardStates.filter((state) => state.withOpener)
  : guestToolCardStates;

function tag(root: HTMLElement) {
  for (const state of states) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const card = frame?.firstElementChild;
    if (!card) continue;
    const mark = (element: Element | null | undefined, name?: string) => element?.setAttribute("data-testid", name ? `${state.id}-${name}` : state.id);
    mark(card);
    if (state.result.kind === "card") {
      const { card: view } = state.result;
      const hasHeader = view.label !== null || view.status !== null;
      const header = hasHeader ? card.children[0] : null;
      mark(header, "header");
      if (view.status) mark(header?.lastElementChild, "status");
      const body = hasHeader ? card.children[1] : card.children[0];
      mark(body, "body");
      if (view.title !== null) mark(body?.firstElementChild, "title");
      const list = body?.querySelector("dl");
      mark(list, "field");
      list?.querySelectorAll(":scope > div").forEach((cell, index) => mark(cell, `field-${index}`));
      mark(body?.querySelector("a"), "link");
      mark(body?.querySelector("button"), "open");
    } else {
      const list = card.querySelector("ul");
      mark(list, "list");
      list?.querySelectorAll(":scope > li").forEach((row, index) => {
        mark(row, `row-${index}`);
        mark(row.querySelector("button"), `row-${index}-open`);
      });
      const more = card.children[1];
      if (state.result.hidden > 0) mark(more, "more");
    }
  }
}

export function GuestToolCardFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useGuestsStore.getState().guests;
    useGuestsStore.setState({ guests: [{
      id: GUEST_ID, name: "Fixture panel", icon: "external-link", attach: "dialog",
      entry: "index.html", entryMobile: true, capabilities: { requested: [], granted: [] },
    }] });
    setReady(true);
    return () => useGuestsStore.setState({ guests: previous });
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready ? states.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <GuestToolCard result={state.result} guestId={state.withOpener ? GUEST_ID : "uninstalled-fixture"} tool={GUEST_TOOL} />
            </div>
          )) : null}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}

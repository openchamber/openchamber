import * as React from "react";

import { QuoteCommentMenu } from "@/components/comments/QuoteCommentMenu";
import { I18nProvider } from "@/lib/i18n";

import {
  QUOTE_FIXTURE_GAP,
  QUOTE_FIXTURE_PADDING,
  QUOTE_FRAME_HEIGHT,
  quoteCommentMenuStates,
  quoteFrameAnchor,
  quoteMenuTestID,
} from "../../../src/ui/quote-comment-menu.states";

const set = (element: Element | null | undefined, id: string) => {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
};

function MenuPortals() {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const owners = new WeakMap<Element, string>();
    let next = 0;
    const run = () => {
      observer.disconnect();
      for (const child of [...document.body.children]) {
        if (child === fixture || child.tagName === "SCRIPT" || owners.has(child)) continue;
        const state = quoteCommentMenuStates[next];
        if (!state) continue;
        next += 1;
        owners.set(child, state.id);
        fixture.append(child);
      }
      for (const child of [...fixture.children]) {
        const id = owners.get(child);
        if (!id) continue;
        const menu = quoteMenuTestID(id);
        set(child, menu);
        const field = child.firstElementChild;
        const input = field?.querySelector("textarea") ? field.firstElementChild : null;
        if (input) set(input, `${menu}-input`);
        else set(child.querySelector("button"), `${menu}-comment`);
      }
      observer.observe(document.body, { childList: true });
      observer.observe(fixture, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function QuoteCommentMenuFixture() {
  return (
    <I18nProvider>
      <MenuPortals />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: QUOTE_FIXTURE_GAP, padding: QUOTE_FIXTURE_PADDING }}>
        {quoteCommentMenuStates.map((state, index) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: QUOTE_FRAME_HEIGHT }}>
            <div data-testid={state.id} style={{ display: "flex", flexDirection: "column", height: "100%" }}>
              <QuoteCommentMenu
                anchor={quoteFrameAnchor(state, index)}
                quote={state.quote}
                fileLabel={state.fileLabel}
                onClose={() => undefined}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

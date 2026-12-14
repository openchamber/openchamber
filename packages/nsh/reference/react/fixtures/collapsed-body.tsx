import * as React from "react";

import { CollapsedBody } from "@/components/references/CollapsedBody";
import { I18nProvider } from "@/lib/i18n";

import { collapsedBodyStates } from "../../../src/ui/collapsed-body.states";

function tag(root: HTMLElement) {
  for (const state of collapsedBodyStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame || !state.collapsed) continue;
    const clip = frame.firstElementChild;
    clip?.setAttribute("data-testid", `${state.id}-clip`);
    clip?.querySelector("[data-collapsed-content]")?.setAttribute("data-testid", `${state.id}-content`);
    const button = frame.querySelector(":scope > button");
    const label = button?.textContent ?? "";
    if (button) button.setAttribute("data-testid", `${state.id}-${label.includes("Collapse") ? "collapse" : "expand"}`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function CollapsedBodyFixture() {
  return (
    <I18nProvider>
      <Tagger />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
        {collapsedBodyStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <CollapsedBody collapsed={state.collapsed}>
              <div className="flex flex-col gap-3">
                {state.paragraphs.map((paragraph) => <p key={paragraph} className="typography-ui-label">{paragraph}</p>)}
              </div>
            </CollapsedBody>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

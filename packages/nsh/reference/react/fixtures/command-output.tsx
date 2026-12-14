import { useLayoutEffect } from "react";

import { CommandOutput } from "@/components/chat/message/parts/toolRow/CommandOutput";

import { commandOutputStates } from "../../../src/ui/command-output.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function tagRows(root: HTMLElement) {
  for (const { id } of commandOutputStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > div`);
    row?.setAttribute("data-testid", id);
    row?.querySelector("button")?.setAttribute("data-testid", `${id}-copy`);
  }
}

export function CommandOutputFixture() {
  useLayoutEffect(() => {
    const tagTooltip = () => {
      const popup = document.querySelector('[data-slot="tooltip-content"]');
      const button = document.querySelector<HTMLButtonElement>('[data-testid$="-copy"]:is(:hover, :focus-visible)');
      if (popup && button) popup.setAttribute("data-testid", `${button.dataset.testid}-tooltip`);
    };
    const observer = new MutationObserver(tagTooltip);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <LogoProviders>
      <Tagger apply={tagRows} />
      <PortalsInFixture />
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 56px 16px" }}>
        {commandOutputStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <CommandOutput {...props} />
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}

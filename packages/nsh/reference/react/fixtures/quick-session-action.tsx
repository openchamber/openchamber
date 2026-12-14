import { useEffect, useRef, useState } from "react";

import { QuickSessionAction } from "@/components/session/sidebar/sessions/QuickSessionAction";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { archiveLabelKey, deleteLabelKey, quickSessionActionFixtureStates } from "../../../src/ui/quick-session-action.states";
import { Tag } from "./tag";

type State = ReturnType<typeof quickSessionActionFixtureStates>[number];

function ActionFrame({ state }: { state: State }) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<"archive" | "delete" | null>(null);
  const { shiftHeld, tooltipOpen, ...actionProps } = state.props;
  const labels = (key: typeof archiveLabelKey | typeof deleteLabelKey) => state.locale ? arabic[key] : t(key);
  const id = state.id;

  useEffect(() => {
    const button = frame.current?.querySelector("button");
    if (!button) return;
    button.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    const update = () => {
      if (!button.hasAttribute("data-popup-open")) return;
      const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
      if (!tooltip) return;
      tooltip.setAttribute("data-testid", `${id}-tooltip`);
      tooltip.dir = state.direction;
    };
    const observer = new MutationObserver(update);
    observer.observe(button, { attributes: true, attributeFilter: ["data-popup-open"] });
    observer.observe(document.body, { childList: true, subtree: true });
    if (shiftHeld) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", shiftKey: true }));
    if (tooltipOpen) button.focus();
    update();
    return () => {
      observer.disconnect();
      if (shiftHeld) window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }));
    };
  }, [id, shiftHeld, state.direction, tooltipOpen]);

  return (
    <div ref={frame} dir={state.direction} data-testid={`${id}-frame`} style={{ position: "relative", display: "flex", width: state.width }}>
      <Tag id={id}>
        <QuickSessionAction
          {...actionProps}
          archiveLabel={labels(archiveLabelKey)}
          deleteLabel={labels(deleteLabelKey)}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onArchive={() => setResult("archive")}
          onDelete={() => setResult("delete")}
        />
      </Tag>
      {result ? <span data-testid={`${id}-${result}-called`} style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 1, height: 1, pointerEvents: "none" }} /> : null}
    </div>
  );
}

export function QuickSessionActionFixture() {
  const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={400}>
        <div className="bg-background" style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", verticalAlign: "top", gap: 48, padding: "64px 96px" }}>
          {quickSessionActionFixtureStates(state).map((entry) => <ActionFrame key={entry.id} state={entry} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

import { useCallback } from "react";

import { DictationStatusControls } from "@/components/dictation/DictationStatusControls";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DictationStatusActions } from "@/lib/dictation/fieldDictation";
import { I18nProvider } from "@/lib/i18n";

import { DICTATION_BUTTON_CLASS, dictationStatusControlsStates } from "../../../src/ui/dictation-status-controls.states";
import { Tagger } from "./tag";

const noop = () => {};

const actions: DictationStatusActions = {
  finish: noop,
  cancel: noop,
  retry: noop,
  discard: noop,
  acceptPartial: noop,
  subscribeLevel: () => noop,
};

const BUTTON_KEYS = {
  recording: ["cancel", "insert"],
  failed: ["discard", "retry", "accept"],
} as const;

export function DictationStatusControlsFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const state of dictationStatusControlsStates) {
      const row = root.querySelector(`[data-testid="${state.id}"]`);
      if (!row) continue;
      const status = row.querySelector("[role=status]");
      status?.setAttribute("data-testid", `${state.id}-status`);
      if (state.view.status === "recording") {
        status?.querySelector("[aria-hidden] > span")?.setAttribute("data-testid", `${state.id}-dot`);
        status?.querySelector(":scope > span:last-child")?.setAttribute("data-testid", `${state.id}-duration`);
      }
      const keys = state.view.status === "recording" ? BUTTON_KEYS.recording : state.view.status === "failed" ? BUTTON_KEYS.failed : [];
      row.querySelectorAll("button").forEach((button, index) => {
        const key = keys[index];
        if (key) button.setAttribute("data-testid", `${state.id}-${key}`);
      });
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {dictationStatusControlsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} className="flex min-h-7 items-center gap-1">
                <DictationStatusControls
                  view={state.view}
                  actions={state.actions ? actions : null}
                  buttonClassName={DICTATION_BUTTON_CLASS}
                  iconClassName={state.iconClassName}
                />
              </div>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}

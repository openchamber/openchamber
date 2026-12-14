import { useLayoutEffect, useState } from "react";

import { SourceBoardChecksDialog } from "@/components/sourceBoard/SourceBoardChecksDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { createWebAPIs } from "../../../../web/src/api/index";
import { checkContext, checkPull, checksDialogState } from "../../../src/ui/source-board-checks-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = checksDialogState(new URLSearchParams(location.search).get("state") ?? "");
const noop = () => undefined;
const pull = checkPull(state.number);

export function SourceBoardChecksDialogFixture() {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(state.open);
  const [answer] = useState(() => ({ ci: state.ci }));
  const [api] = useState(() => {
    const web = createWebAPIs();
    return { ...web, sourceControl: { ...web.sourceControl, changeRequestContext: async () => {
      if (state.loading) await new Promise<void>(() => undefined);
      if (state.error) throw new Error(state.error);
      return { identity: checkContext, project: null, changeRequest: null, issueComments: [], reviewComments: [], files: [], ci: answer.ci };
    } } };
  });
  useLayoutEffect(() => {
    const originalSet = window.setInterval;
    const originalClear = window.clearInterval;
    const callbacks = new Map<number, () => void>();
    let id = -1;
    let next = 0;
    window.setInterval = (handler, period, ...args) => {
      if (period !== 35_000 || !(handler instanceof Function)) return originalSet(handler, period, ...args);
      const current = id--;
      callbacks.set(current, () => handler(...args));
      return current;
    };
    window.clearInterval = (id) => { if (id !== undefined && callbacks.delete(id)) return; originalClear(id); };
    const refresh = (event: KeyboardEvent) => {
      if (event.key !== "F9" || callbacks.size === 0) return;
      const ci = state.next?.[next++];
      if (ci !== undefined) answer.ci = ci;
      for (const callback of callbacks.values()) callback();
    };
    window.addEventListener("keydown", refresh);
    setReady(true);
    return () => { window.setInterval = originalSet; window.clearInterval = originalClear; window.removeEventListener("keydown", refresh); };
  }, [answer]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: 720, height: 640 }}>
            {ready ? <SourceBoardChecksDialog pull={pull} context={checkContext} open={open} onOpenChange={setOpen} onAttachFailed={state.attach ? noop : undefined} /> : null}
            <PortalsInFixture />
            <Tagger apply={(root) => {
              const dialog = root.querySelector('[role="dialog"]');
              dialog?.setAttribute("data-testid", state.id);
              const label = useI18nStore.getState().dictionary["gitView.pr.actions.resolveFailedChecks"];
              [...dialog?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-attach`);
            }} />
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}

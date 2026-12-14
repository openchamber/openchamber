import { type CSSProperties, useLayoutEffect } from "react";
import { Popover } from "@base-ui/react/popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HunkActions } from "@/components/views/git/HunkActions";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { HUNK_ACTIONS_LOCALE, hunkActionsStates } from "../../../src/ui/hunk-actions.states";
import { Tagger } from "./tag";

function tagHunkActions(root: HTMLElement) {
  const popup = root.querySelector('[data-slot="tooltip-content"][data-open]');
  for (const { id, props } of hunkActionsStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const capsule = frame?.querySelector("[data-hunk-actions]")?.firstElementChild?.firstElementChild;
    capsule?.setAttribute("data-testid", id);
    const actions = props.staged ? ["unstage"] : ["discard", "stage"];
    capsule?.querySelectorAll("button").forEach((button, index) => {
      const actionId = `${id}-${actions[index]}`;
      const trigger = button.closest('[data-slot="tooltip-trigger"]');
      const busy = button.querySelector(".animate-spin") !== null;
      button.setAttribute("data-testid", actionId);
      trigger?.setAttribute("data-testid", `${actionId}-${busy ? "busy-trigger" : "hint"}`);
      if (trigger?.hasAttribute("data-popup-open")) popup?.setAttribute("data-testid", `${actionId}-tooltip`);
    });
  }
}

export function HunkActionsFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: HUNK_ACTIONS_LOCALE, dictionary: dict });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagHunkActions} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: "max-content", gap: 12, padding: "40px 112px" }}>
              {hunkActionsStates.map(({ id, width, direction, props: { actionOffset, ...props } }) => {
                const style = {
                  position: "relative",
                  width,
                  height: 48,
                  "--oc-hunk-action-offset": actionOffset === undefined ? undefined : `${actionOffset}px`,
                } satisfies CSSProperties & { "--oc-hunk-action-offset"?: string };
                return (
                  <div key={id} dir={direction} data-testid={`${id}-frame`} style={style} tabIndex={id === "hunk-actions-revealed" ? 0 : undefined}>
                    <HunkActions {...props} onAction={() => undefined} />
                  </div>
                );
              })}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}

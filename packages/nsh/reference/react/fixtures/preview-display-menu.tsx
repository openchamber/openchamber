import { useLayoutEffect, useRef } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Popover } from "@base-ui/react/popover";

import { PreviewDisplayMenu } from "@/components/references/previewDisplayMenu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { DEFAULT_REFERENCE_PREVIEW_DISPLAY, writeReferencePreviewDisplay } from "@/stores/useReferencePreviewDisplayStore";

import { previewDisplayMenuCases, type PreviewDisplayMenuState } from "../../../src/ui/preview-display-menu.states";

function PreviewCase({ state }: { state: PreviewDisplayMenuState }) {
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = frame.current;
    const button = container?.querySelector("button");
    if (!container || !button) return;
    button.setAttribute("data-testid", state.id);

    const tag = () => {
      const items = container.querySelectorAll('[role="menuitemcheckbox"]');
      items[0]?.setAttribute("data-testid", `${state.id}-newest-first`);
      items[1]?.setAttribute("data-testid", `${state.id}-collapse-description`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(container, { subtree: true, childList: true });
    tag();

    const opening = state.defaultOpen
      ? requestAnimationFrame(() => {
          button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
          button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, detail: 1 }));
        })
      : undefined;
    return () => {
      observer.disconnect();
      if (opening !== undefined) cancelAnimationFrame(opening);
    };
  }, [state]);

  return (
    <DirectionProvider direction={state.direction}>
      <div
        ref={frame}
        dir={state.direction}
        data-slot="dialog-content"
        data-testid={`${state.id}-frame`}
        style={{ display: "flex", justifyContent: "flex-end", alignItems: "flex-start", width: state.width, height: 100 }}
      >
        <PreviewDisplayMenu />
      </div>
    </DirectionProvider>
  );
}

export function PreviewDisplayMenuFixture() {
  const selected = new URLSearchParams(location.search).get("state");
  const states = previewDisplayMenuCases(selected ?? undefined);
  const state = states[0];
  const root = document.getElementById("fixture");

  useLayoutEffect(() => {
    writeReferencePreviewDisplay({ ...DEFAULT_REFERENCE_PREVIEW_DISPLAY, ...state?.settings });
    void useI18nStore.getState().setLocale(state?.locale ?? "en");
  }, [state]);

  useLayoutEffect(() => {
    if (!root) return;
    let active: string | undefined;
    const markTrigger = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>("button[data-testid]");
      if (button?.dataset.testid) active = button.dataset.testid;
    };
    const observer = new MutationObserver(() => {
      if (!active) return;
      for (const tooltip of root.querySelectorAll('[data-slot="tooltip-content"]:not([data-testid])')) {
        tooltip.setAttribute("data-testid", `${active}-tooltip`);
      }
    });
    observer.observe(root, { subtree: true, childList: true });
    root.addEventListener("pointerover", markTrigger, true);
    root.addEventListener("focusin", markTrigger, true);
    return () => {
      observer.disconnect();
      root.removeEventListener("pointerover", markTrigger, true);
      root.removeEventListener("focusin", markTrigger, true);
    };
  }, [root]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={root}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {states.map((entry) => <PreviewCase key={entry.id} state={entry} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}

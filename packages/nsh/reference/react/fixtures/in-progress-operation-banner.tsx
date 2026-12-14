import { Popover } from "@base-ui/react/popover";
import { useEffect, useLayoutEffect } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { InProgressOperationBanner } from "@/components/views/git/InProgressOperationBanner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import {
  inProgressOperationBannerColumns,
  inProgressOperationBannerLocale,
  inProgressOperationBannerStates,
} from "../../../src/ui/in-progress-operation-banner.states";

function tagBanners() {
  const root = document.getElementById("fixture");
  if (!root) return;

  const tag = () => {
    observer.disconnect();
    for (const { id, props } of inProgressOperationBannerStates) {
      const banner = root.querySelector(`[data-testid="${id}-frame"] > div`);
      if (!banner) continue;

      banner.setAttribute("data-testid", id);
      const [title, description, hint] = banner.querySelectorAll("p");
      title?.setAttribute("data-testid", `${id}-title`);
      description?.setAttribute("data-testid", `${id}-description`);
      hint?.setAttribute("data-testid", `${id}-hint`);

      const [abort, next] = banner.querySelectorAll("button");
      for (const [action, button] of [["abort", abort], [props.conflictCount ? "resolve" : "continue", next]] as const) {
        if (!button) continue;

        const buttonID = `${id}-${action}`;
        button.setAttribute("data-testid", buttonID);
        button.querySelector("svg.animate-spin")?.setAttribute("data-testid", `${buttonID}-pending`);
        const trigger = button.parentElement;
        trigger?.setAttribute("data-testid", `${buttonID}-trigger`);
        if (!trigger?.hasAttribute("data-popup-open")) continue;

        const popupID = trigger.getAttribute("aria-describedby");
        const popup = (popupID && document.getElementById(popupID))
          || root.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
        if (!popup) continue;

        popup.setAttribute("data-testid", `${buttonID}-tooltip`);
      }
    }
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-popup-open", "aria-describedby", "class"],
    });
  };
  const observer = new MutationObserver(tag);
  tag();
  return () => observer.disconnect();
}

export function InProgressOperationBannerFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => {
    void useI18nStore.getState().setLocale(inProgressOperationBannerLocale);
  }, []);
  useLayoutEffect(tagBanners, []);

  if (locale !== inProgressOperationBannerLocale) return null;

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {inProgressOperationBannerColumns.map((column) => (
                <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
                  {column.map(({ id, width, direction, props, resolveWithAI, holdOperation }) => {
                    const runOperation = () => holdOperation ? new Promise<void>(() => {}) : Promise.resolve();
                    return (
                      <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                        <InProgressOperationBanner
                          {...props}
                          onContinue={runOperation}
                          onAbort={runOperation}
                          onResolveWithAI={resolveWithAI ? () => {} : undefined}
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}

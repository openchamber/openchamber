import { useEffect } from "react";

import { PreviewRefreshButton } from "@/components/references/PreviewRefreshButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import {
  PREVIEW_REFRESH_DURATION,
  PREVIEW_REFRESH_LOCALE,
  previewRefreshButtonStates,
} from "../../../src/ui/preview-refresh-button.states";

function tagTooltips() {
  const fixture = document.getElementById("fixture");
  if (!fixture) return;

  for (const { id } of previewRefreshButtonStates) {
    const trigger = fixture.querySelector(`[data-testid="${id}-trigger"]`);
    const description = trigger?.getAttribute("aria-describedby");
    const popup = description ? document.getElementById(description) : null;
    if (!popup) continue;
    popup.dataset.testid = `${id}-tooltip`;
    if (fixture.contains(popup)) continue;
    let portal = popup;
    while (portal.parentElement && portal.parentElement !== document.body) {
      portal = portal.parentElement;
    }
    fixture.append(portal);
  }
}

export function PreviewRefreshButtonFixture() {
  const ready = useI18nStore((state) => state.locale === PREVIEW_REFRESH_LOCALE);

  useEffect(() => {
    void useI18nStore.getState().setLocale(PREVIEW_REFRESH_LOCALE);
    const observer = new MutationObserver(tagTooltips);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div className="flex flex-col items-start gap-3 px-16 py-4">
          {ready && previewRefreshButtonStates.map(({ id, width, direction, className, rejects }) => (
            <div
              key={id}
              data-testid={`${id}-frame`}
              className="flex items-center"
              dir={direction}
              style={{ width }}
              ref={(frame) => {
                const trigger = frame?.querySelector<HTMLElement>('[data-slot="tooltip-trigger"]');
                const button = trigger?.querySelector("button");
                if (trigger) trigger.dataset.testid = `${id}-trigger`;
                if (button) button.dataset.testid = id;
              }}
            >
              <PreviewRefreshButton
                className={className}
                onRefresh={() => new Promise<void>((resolve, reject) => {
                  setTimeout(() => {
                    if (rejects) reject(new Error("Refresh failed"));
                    else resolve();
                  }, PREVIEW_REFRESH_DURATION);
                })}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

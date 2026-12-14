import * as React from "react";

import { ComposerDictation } from "@/components/dictation/ComposerDictation";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { composerDictationClasses, composerDictationStates } from "../../../src/ui/composer-dictation.states";
import { PortalsInFixture } from "./portals";

useConfigStore.setState({ dictationEnabled: true, dictationAutoSend: true });

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = () => {
  for (const { id } of composerDictationStates) {
    const start = document.querySelector<HTMLElement>(`[data-testid="${id}-frame"] button`);
    if (!start) continue;
    tag(start, `${id}-start`);
    if (start.hasAttribute("data-popup-open")) tag(document.querySelector('[data-slot="tooltip-content"]'), `${id}-tooltip`);
  }
};

function TagParts() {
  React.useLayoutEffect(() => {
    tagAll();
    const observer = new MutationObserver(tagAll);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ComposerDictationFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {composerDictationStates.map(({ id, width, height, direction, props }) => (
            <div
              key={id}
              dir={direction}
              data-testid={`${id}-frame`}
              style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "flex-end", width, height }}
            >
              <ComposerDictation
                {...(props.isMobile ? composerDictationClasses.mobile : composerDictationClasses.desktop)}
                isMobile={props.isMobile}
                disabled={props.disabled}
                renderTrigger={props.renderTrigger}
                radius={props.isMobile ? 20 : 12}
                onInsert={() => undefined}
                onInsertAndSend={() => undefined}
              />
            </div>
          ))}
          <TagParts />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

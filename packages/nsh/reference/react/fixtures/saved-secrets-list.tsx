import { SavedSecretsList } from "@/components/sections/shared/SavedSecretsList";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as dictionary } from "@/lib/i18n/messages/de";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useLayoutEffect } from "react";

import { savedSecretsListLocale, savedSecretsListStates } from "../../../src/ui/saved-secrets-list.states";
import { Tag, Tagger } from "./tag";

function tagControls(root: HTMLElement) {
  for (const { id } of savedSecretsListStates) {
    const list = root.querySelector(`[data-testid="${id}"]`);
    list?.querySelector("ul")?.setAttribute("data-testid", `${id}-list`);
    list?.querySelectorAll("li").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
      row.querySelector("button")?.setAttribute("data-testid", `${id}-remove-${index}`);
    });
    const hint = list?.querySelector("button[aria-expanded]");
    hint?.setAttribute("data-testid", `${id}-hint`);
  }
}

export function SavedSecretsListFixture() {
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: savedSecretsListLocale, dictionary });
    return () => useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
  }, []);

  useLayoutEffect(() => {
    const tagPopup = () => {
      const hint = document.querySelector<HTMLElement>('#fixture [data-testid$="-hint"][aria-expanded="true"]');
      const popupId = hint?.getAttribute("aria-describedby");
      const popup = (popupId && document.getElementById(popupId)) || document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
      if (hint && popup) popup.setAttribute("data-testid", `${hint.dataset.testid}-popup`);
    };
    const observer = new MutationObserver(tagPopup);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "aria-describedby"] });
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
          {savedSecretsListStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <SavedSecretsList {...props} onRemove={() => undefined} />
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={tagControls} />
      </TooltipProvider>
    </I18nProvider>
  );
}

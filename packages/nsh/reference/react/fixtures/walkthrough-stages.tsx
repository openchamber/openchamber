import { useLayoutEffect } from "react";

import { WalkthroughStages } from "@/components/views/walkthrough/WalkthroughStages";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as italian } from "@/lib/i18n/messages/it";

import { walkthroughStagesStates } from "../../../src/ui/walkthrough-stages.states";
import { Tagger } from "./tag";

function tagStages(root: HTMLElement) {
  for (const { id } of walkthroughStagesStates) {
    const list = root.querySelector(`[data-testid="${id}-frame"] > ul`);
    list?.setAttribute("data-testid", id);
    list?.querySelectorAll(":scope > li").forEach((row, index) => {
      const rowId = `${id}-${index}`;
      row.setAttribute("data-testid", rowId);
      const marker = row.firstElementChild?.firstElementChild;
      const kind = marker?.hasAttribute("data-spinner") ? "active" : marker?.matches("svg") ? "done" : "pending";
      marker?.setAttribute("data-testid", `${rowId}-${kind}`);
    });
  }
}

export function WalkthroughStagesFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "it", dictionary: italian });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {walkthroughStagesStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <WalkthroughStages {...props} />
          </div>
        ))}
      </div>
      <Tagger apply={tagStages} />
    </I18nProvider>
  );
}

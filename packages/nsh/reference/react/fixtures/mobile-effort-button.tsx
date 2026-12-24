import { useLayoutEffect } from "react";

import { MobileEffortButton } from "@/components/chat/MobileEffortButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  getMobileEffortButtonState,
  mobileEffortButtonStandaloneStates,
  mobileEffortButtonStoreState,
} from "../../../src/ui/mobile-effort-button.states";
import { Tagger } from "./tag";

export function MobileEffortButtonFixture() {
  const state = getMobileEffortButtonState(new URLSearchParams(location.search).get("unit") ?? "");
  useLayoutEffect(() => {
    const apply = () => useConfigStore.setState(mobileEffortButtonStoreState(state.store));
    apply();
    const keepModelsWhenTheAppPicksItsFolder = useConfigStore.subscribe(({ providers }) => { if (providers.length === 0) apply(); });
    if (state.locale !== "en") void useI18nStore.getState().setLocale(state.locale);
    return keepModelsWhenTheAppPicksItsFolder;
  }, [state]);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {state.frames.map(({ id, width, direction, className }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
            <MobileEffortButton
              className={className}
              onCycleThinking={() => useConfigStore.getState().cycleCurrentVariant()}
              onOpenThinking={() => undefined}
            />
          </div>
        ))}
      </div>
      <Tagger apply={(root) => {
        for (const { id } of state.frames) {
          const button = root.querySelector(`[data-testid="${id}-frame"] > button`);
          button?.setAttribute("data-testid", id);
          button?.children[0]?.setAttribute("data-testid", `${id}-separator`);
          button?.children[1]?.setAttribute("data-testid", `${id}-label`);
        }
      }} />
    </I18nProvider>
  );
}

export const mobileEffortButtonFixtureEntries = mobileEffortButtonStandaloneStates.map(
  ({ frames }) => [frames[0].id, MobileEffortButtonFixture] as const,
);

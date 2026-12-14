import { useEffect } from "react";

import { WorkingPlaceholder } from "@/components/chat/message/parts/WorkingPlaceholder";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useEasterEggCopy } from "@/lib/easter-eggs/easterEggCopy";
import { useUIStore } from "@/stores/useUIStore";

import { customIcon, customProvider, fixtureLocale, workingPlaceholderStates } from "../../../src/ui/working-placeholder.states";
import { Tagger } from "./tag";

function tagStatuses(root: HTMLElement) {
  for (const { id } of workingPlaceholderStates) {
    const status = root.querySelector(`[data-testid="${id}-frame"] > [role="status"]`);
    status?.setAttribute("data-testid", id);
    status?.querySelector(":scope > :is(img, svg)")?.setAttribute("data-testid", `${id}-logo`);
  }
}

function WorkingPlaceholderFrames() {
  const copy = useEasterEggCopy();
  const language = useI18nStore((state) => state.locale);
  if (language !== fixtureLocale || !copy) return null;

  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
      {workingPlaceholderStates.map(({ id, width, height, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
          <WorkingPlaceholder {...props} />
        </div>
      ))}
      <Tagger apply={tagStatuses} />
    </div>
  );
}

export function WorkingPlaceholderFixture() {
  useEffect(() => {
    useUIStore.setState((state) => ({ customProviderIcons: { ...state.customProviderIcons, [customProvider]: customIcon } }));
    void useI18nStore.getState().setLocale(fixtureLocale);
  }, []);

  return (
    <I18nProvider>
      <WorkingPlaceholderFrames />
    </I18nProvider>
  );
}

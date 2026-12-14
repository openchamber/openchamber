import { useLayoutEffect } from "react";

import { MobileSidebarFocusChip } from "@/apps/mobileSidebar/MobileSidebarFocusChip";
import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { clearSidebarFocus, focusSidebarSection } from "@/components/session/sidebar/sections/sectionActions";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as english } from "@/lib/i18n/messages/en";
import { dict as french } from "@/lib/i18n/messages/fr";

import { mobileSidebarFocusChipFixtureLocale, mobileSidebarFocusChipStates } from "../../../src/ui/mobile-sidebar-focus-chip.states";
import { Tagger } from "./tag";

function tagChips(root: HTMLElement) {
  for (const { id } of mobileSidebarFocusChipStates) {
    root.querySelector(`[data-testid="${id}-frame"] button`)?.setAttribute("data-testid", id);
  }
  root.querySelector('[data-live-chip] button')?.setAttribute("data-testid", "mobile-sidebar-focus-chip-live");
}

function InteractiveChip() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Button data-testid="focus-list" onClick={() => focusSidebarSection("attention")}>{t("sessions.sidebar.sections.template.waiting")}</Button>
      <Button data-testid="reset-list" onClick={() => useMobileSidebarRowsStore.getState().reset()}>{t("mobile.sessions.showAllAria")}</Button>
      <div className="w-80" data-live-chip><MobileSidebarFocusChip /></div>
    </div>
  );
}

export function MobileSidebarFocusChipFixture() {
  const params = new URLSearchParams(location.search);
  const selected = params.get("case");
  const interactive = params.has("interactive") || selected === "mobile-sidebar-focus-chip-live-empty" || selected === "mobile-sidebar-focus-chip-touch";
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState(interactive ? { locale: "en", dictionary: english } : { locale: mobileSidebarFocusChipFixtureLocale, dictionary: french });
    if (interactive) clearSidebarFocus();
    else focusSidebarSection("attention");
    return () => {
      clearSidebarFocus();
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, [interactive]);

  return (
    <I18nProvider>
      <Tagger apply={tagChips} />
      {interactive ? <InteractiveChip /> : <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileSidebarFocusChipStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            {props.focus ? <MobileSidebarFocusChip /> : null}
          </div>
        ))}
      </div>}
    </I18nProvider>
  );
}

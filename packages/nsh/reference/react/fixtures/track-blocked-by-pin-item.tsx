import { useLayoutEffect } from "react";

import { TrackBlockedByPinItem } from "@/components/session/sidebar/sessions/TrackBlockedByPinItem";
import { dropdownSessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as dictionary } from "@/lib/i18n/messages/uk";

import { trackBlockedByPinItemFixtureLocale, trackBlockedByPinItemStates } from "../../../src/ui/track-blocked-by-pin-item.states";
import { Tagger } from "./tag";

function tagRows(root: HTMLElement) {
  for (const { id } of trackBlockedByPinItemStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector('[data-slot="tooltip-trigger"]')?.setAttribute("data-testid", `${id}-hint-trigger`);
    const row = frame?.querySelector('[role="menuitem"]');
    row?.setAttribute("data-testid", id);
    row?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    row?.querySelector(":scope > span > span:first-child")?.setAttribute("data-testid", `${id}-label`);
    row?.querySelector(":scope > span > span:nth-child(2)")?.setAttribute("data-testid", `${id}-inline-hint`);
  }
}

export function TrackBlockedByPinItemFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: trackBlockedByPinItemFixtureLocale, dictionary });
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tagRows} />
      <div className="text-surface-elevated-foreground" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, width: 640 }}>
        {trackBlockedByPinItemStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <DropdownMenu open modal={false}>
              <TrackBlockedByPinItem Item={dropdownSessionMenuSlots.Item} {...props} />
            </DropdownMenu>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

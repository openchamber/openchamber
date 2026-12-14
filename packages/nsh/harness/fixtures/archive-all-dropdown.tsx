import { host, inputModality, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ArchiveAllDropdown } from "../../src/ui/archive-all-dropdown";
import { archiveAllDropdownLocale, archiveAllDropdownStates } from "../../src/ui/archive-all-dropdown.states";
import { probe } from "../probe";

export function ArchiveAllDropdownFixture() {
  const ready = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(archiveAllDropdownLocale).then((loaded) => ready.set(loaded));

  return (
    <View testID="fixture" class="self-start items-start bg-background px-28 py-4 text-foreground antialiased">
      {ready() ? archiveAllDropdownStates.map(({ id, width, direction, menuOpen, tooltipOpen, hasAction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }} class="h-24 flex-row justify-end items-start">
          <ArchiveAllDropdown
            testID={id}
            defaultOpen={menuOpen}
            tooltipOpen={tooltipOpen && inputModality() === null ? true : undefined}
            onArchiveAll={hasAction ? probe(`${id}:onArchiveAll`) : undefined}
          />
        </View>
      )) : null}
      <View testID="archive-all-dropdown-outside" class="h-8 w-24" focusable={false} onPress={probe("outside")} />
    </View>
  );
}

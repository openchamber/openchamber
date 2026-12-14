import { effect, host, keymap, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from "../../src/ui/settings-sidebar-search";
import { settingsSidebarSearchStates } from "../../src/ui/settings-sidebar-search.states";
import type { SettingsSidebarSearchState } from "../../src/ui/settings-sidebar-search.states";
import { probe } from "../probe";

function SearchState({ id, width, direction, value }: SettingsSidebarSearchState) {
  const query = signal(value);
  const changed = probe(`${id}:onChange`);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SettingsSidebarSearch testID={id} value={query()} onChange={(next) => {
        query.set(next);
        changed();
      }} />
      {query().trim() ? <SettingsSidebarNoMatches testID={`${id}-message`} query={query()} /> : null}
    </View>
  );
}

export function SettingsSidebarSearchFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("uk");
  effect(() => keymap.bind("escape", probe("escape:parent"), { when: "always" }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === "uk" ? settingsSidebarSearchStates.map((state) => <SearchState {...state} />) : null}
    </View>
  );
}

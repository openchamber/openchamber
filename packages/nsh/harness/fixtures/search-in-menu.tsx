import { host, platform, signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { SearchInMenu } from "../../src/ui/search-in-menu";
import { searchInMenuActionKeys, searchInMenuScopes, searchInMenuStates } from "../../src/ui/search-in-menu.states";
import type { SearchInMenuState } from "../../src/ui/search-in-menu.states";
import { probe } from "../probe";

function SearchInMenuFrame(props: { state: SearchInMenuState; enabled: boolean }) {
  const { id, width, direction, props: initial, action } = props.state;
  const scope = signal(initial.scope);
  const onChange = probe(`${id}:onChange`);
  const actionLabel = () => {
    locale();
    return t(searchInMenuActionKeys[action ?? "save"]);
  };
  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction, height: initial.mobile ? 36 : 24 }}>
      <SearchInMenu
        testID={id}
        mobile={initial.mobile}
        scope={scope()}
        scopes={props.enabled ? searchInMenuScopes : undefined}
        onChange={(next) => {
          scope.set(next);
          onChange();
          probe(`${id}:scope:${next}`)();
        }}
        actions={action ? (
          <DropdownMenuItem
            testID={`${id}-action`}
            label={actionLabel()}
            accessibilityLabel={actionLabel()}
            disabled={action === "disabled"}
            onSelect={probe(`${id}:action`)}
          />
        ) : undefined}
      />
    </View>
  );
}

export function SearchInMenuFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const enabled = signal(true);
  const availabilityLabel = () => {
    locale();
    return t("settings.openchamber.messageSearch.title");
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-48 py-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {searchInMenuStates.map((state) => <SearchInMenuFrame state={state} enabled={enabled()} />)}
      <View role="button" testID="search-in-menu-availability" accessibilityLabel={availabilityLabel()} accessibilityState={{ pressed: enabled() }} onPress={() => enabled.set(!enabled())}>
        <Text class="text-[13.5px] leading-5">{availabilityLabel()}</Text>
      </View>
      <View role="button" testID={locale() === "ar" ? "search-in-menu-arabic-ready" : "search-in-menu-arabic"} accessibilityLabel={t("common.language.arabic")} onPress={() => { void showLocale("ar"); }}>
        <Text class="text-[13.5px] leading-5">{t("common.language.arabic")}</Text>
      </View>
    </View>
  );
}

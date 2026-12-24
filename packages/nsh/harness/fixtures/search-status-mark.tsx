import { resource, View } from "nsh";
import { t as translateForLocale } from "nsh/i18n";

import { SearchStatusMark } from "../../src/ui/search-status-mark";
import { searchStatusMarkStates } from "../../src/ui/search-status-mark.states";
import { loadEngineLocale } from "../engine-locale";

export function SearchStatusMarkFixture() {
  const arabic = resource(async () => {
    await loadEngineLocale("ar");
    return translateForLocale("search.omni.status.errorMessagesOnly", { locale: "ar" });
  });

  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background px-64 py-12 text-foreground">
      {searchStatusMarkStates.map(({ id, width, direction, locale, props }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
          <SearchStatusMark testID={id} {...props} failureText={locale === "ar" ? arabic() : undefined} />
        </View>
      ))}
    </View>
  );
}

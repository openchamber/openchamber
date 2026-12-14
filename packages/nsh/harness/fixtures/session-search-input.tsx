import { host, keymap, signal, Text, View } from "nsh";

import { currentIntlLocale, normalizeLocale, showLocale, t } from "../../src/lib/i18n";
import { NumberFormat } from "../../src/lib/i18n/intl";
import { SessionSearchInput } from "../../src/ui/session-search-input";
import {
  SESSION_SEARCH_CLEAR_KEY,
  SESSION_SEARCH_EXTERNAL_VALUE,
  SESSION_SEARCH_LIVE_ID,
  SESSION_SEARCH_PLACEHOLDER_KEY,
  sessionSearchInputStates,
} from "../../src/ui/session-search-input.states";
import { probe } from "../probe";

function LiveSearch() {
  const value = signal("");
  const active = signal(true);
  const mounted = signal(true);
  keymap.bind({
    f2: () => value.set(value() === "" ? SESSION_SEARCH_EXTERNAL_VALUE : ""),
    f3: () => active.set(!active()),
    f4: () => mounted.set(false),
  }, { when: "always" });
  return (
    <View testID={`${SESSION_SEARCH_LIVE_ID}-frame`} style={{ width: 320 }}>
      {mounted() ? <SessionSearchInput
        testID={SESSION_SEARCH_LIVE_ID}
        value={value()}
        active={active()}
        placeholder={t(SESSION_SEARCH_PLACEHOLDER_KEY)}
        clearLabel={t(SESSION_SEARCH_CLEAR_KEY)}
        onSearch={(query) => {
          probe(`${SESSION_SEARCH_LIVE_ID}:search:${query}`)();
          value.set(query);
        }}
        onClose={() => {
          probe(`${SESSION_SEARCH_LIVE_ID}:close`)();
          mounted.set(false);
        }}
      /> : null}
    </View>
  );
}

export function SessionSearchInputFixture() {
  const requestedLocale = String(host.params.locale ?? "");
  if (requestedLocale) void showLocale(normalizeLocale(requestedLocale));
  keymap.bind("escape", probe("session-search-input:parent-escape"), { when: "always" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionSearchInputStates.map(({ id, width, direction, placeholderKey, clearKey, labelKey, trailingCount, closable, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionSearchInput
            testID={id}
            {...props}
            placeholder={t(placeholderKey)}
            label={labelKey ? t(labelKey) : undefined}
            clearLabel={t(clearKey ?? SESSION_SEARCH_CLEAR_KEY)}
            trailing={
              trailingCount === undefined ? undefined : (
                <Text
                  testID={`${id}-trailing`}
                  class="shrink-0 whitespace-nowrap px-1 text-[12px] leading-[17px] tabular-nums text-muted-foreground"
                  accessibilityLabel={t("sessions.sidebar.header.search.matchCountPlural", { count: trailingCount })}
                >
                  {new NumberFormat(currentIntlLocale()).format(trailingCount)}
                </Text>
              )
            }
            onSearch={(query) => probe(`${id}:search:${query}`)()}
            onClose={closable ? probe(`${id}:close`) : undefined}
          />
        </View>
      ))}
      <LiveSearch />
    </View>
  );
}

import { host, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Icon } from "../../src/ui/icon";
import { RowMarkTooltip } from "../../src/ui/row-mark-tooltip";
import { rowMarkTooltipState } from "../../src/ui/row-mark-tooltip.states";

export function RowMarkTooltipFixture() {
  const state = rowMarkTooltipState(String(host.params.state ?? ""));
  if (locale() !== state.locale) void showLocale(state.locale);

  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      {locale() === state.locale ? (
        <View
          testID={`${state.id}-frame`}
          class="flex-row items-center justify-center px-4 pb-4 pt-12"
          style={{ width: state.width }}
        >
          <RowMarkTooltip testID={state.id} label={t(state.labelKey)}>
            <View
              testID={`${state.id}-mark`}
              role="image"
              accessibilityLabel={t(state.labelKey)}
              class={`shrink-0 flex-row items-center ${state.tone}`}
            >
              <Icon testID={`${state.id}-icon`} name={state.icon} class="h-3 w-3" />
            </View>
          </RowMarkTooltip>
        </View>
      ) : null}
    </View>
  );
}

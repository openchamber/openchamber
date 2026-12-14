import { host, signal, Text, View } from "nsh";

import { formatEffortLabel } from "@/components/chat/mobileControlsUtils";

import { showLocale, t } from "../../src/lib/i18n";
import { ThinkingLevelMenu } from "../../src/ui/thinking-level-menu";
import {
  THINKING_LEVEL_MENU_FRAME_STYLE,
  THINKING_LEVEL_MENU_OVERVIEW_OPEN,
  THINKING_LEVEL_MENU_TRIGGER_CLASS,
  thinkingLevelMenuStates,
} from "../../src/ui/thinking-level-menu.states";
import type { ThinkingLevelMenuState } from "../../src/ui/thinking-level-menu.states";
import { probe } from "../probe";

function MenuFrame({ state, defaultOpen }: { state: ThinkingLevelMenuState; defaultOpen: boolean }) {
  const { id, width, direction, disabled, tooltip, props } = state;
  const value = signal(props.value);
  const label = () => value() ? formatEffortLabel(value()) : t("chat.modelControls.default");

  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
      <ThinkingLevelMenu
        {...props}
        testID={id}
        defaultOpen={defaultOpen}
        value={value()}
        onSelect={(next) => {
          probe(`${id}:select:${next ?? "default"}`)();
          value.set(next);
        }}
        tooltip={tooltip && <Text>{t("chat.modelControls.inheritedVariantTooltip", { variant: label() })}</Text>}
        trigger={
          <View
            testID={id}
            role="button"
            disabled={disabled}
            class={`${THINKING_LEVEL_MENU_TRIGGER_CLASS} text-foreground ${disabled ? "opacity-60" : "hover:bg-interactive-hover/50"}`}
            accessibilityLabel={`${t("chat.modelControls.thinking")}: ${label()}`}
          >
            <Text>{label()}</Text>
          </View>
        }
      />
    </View>
  );
}

export function ThinkingLevelMenuFixture() {
  const selected = thinkingLevelMenuStates.find(({ id }) => id === host.params.state);
  if (selected?.locale) void showLocale(selected.locale);
  const { gap, paddingInline, paddingBlock } = THINKING_LEVEL_MENU_FRAME_STYLE;
  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground antialiased"
      style={{ gap, paddingHorizontal: paddingInline, paddingVertical: paddingBlock }}
    >
      {(selected ? [selected] : thinkingLevelMenuStates).map((state) => (
        <MenuFrame state={state} defaultOpen={selected ? state.defaultOpen === true : state.id === THINKING_LEVEL_MENU_OVERVIEW_OPEN} />
      ))}
    </View>
  );
}

import { host, platform, signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SidebarTopBar } from "../../src/ui/sidebar-top-bar";
import { sidebarTopBarStates, slotActionClass, slotActionKey, slotLongLabelKey } from "../../src/ui/sidebar-top-bar.states";
import { probe } from "../probe";

function SlotAction(props: { id: string; disabled: boolean }) {
  const pressed = signal(false);
  const record = probe(`press:${props.id}`);
  return (
    <View
      testID={props.id}
      class={`${slotActionClass} ${pressed() ? "bg-interactive-selection" : ""}`}
      role="button"
      accessibilityLabel={t(slotActionKey)}
      accessibilityState={{ disabled: props.disabled, pressed: pressed() }}
      disabled={props.disabled}
      onPress={() => {
        record();
        pressed.set(!pressed());
      }}
    >
      <Text>{t(slotActionKey)}</Text>
    </View>
  );
}

function SidebarTopBarFixtureBody(scaled: boolean) {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("uk");
  const rootFontSize = scaled ? 24 : undefined;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === "uk" ? sidebarTopBarStates.map(({ id, width, direction, props, action }) => {
        const attached = probe(`slot:${id}`);
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <SidebarTopBar testID={id} actionsSlotRef={(node) => { if (node) attached(); }} rootFontSize={rootFontSize} {...props}>
              {action === "long-label"
                ? <Text class="whitespace-nowrap text-[13px] leading-[18px]">{t(slotLongLabelKey)}</Text>
                : action && <SlotAction id={`${id}-action`} disabled={action === "disabled"} />}
            </SidebarTopBar>
          </View>
        );
      }) : null}
    </View>
  );
}

export function SidebarTopBarFixture() {
  return SidebarTopBarFixtureBody(host.params.scaled === "true" || host.params.state === "sidebar-top-bar-scaled");
}

export function SidebarTopBarScaledFixture() {
  return SidebarTopBarFixtureBody(true);
}

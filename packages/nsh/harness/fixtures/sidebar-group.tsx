import { host, platform, signal, Text, View } from "nsh";

import { SidebarGroup } from "../../src/ui/sidebar-group";
import { sidebarGroupStates } from "../../src/ui/sidebar-group.states";
import { probe } from "../probe";

function SidebarGroupRow({ id, label, pressedLabel, disabled }: {
  id: string;
  label: string;
  pressedLabel?: string;
  disabled?: boolean;
}) {
  const pressed = signal(false);
  const record = probe(id);
  const name = () => pressed() ? (pressedLabel ?? label) : label;

  return (
    <View
      testID={id}
      role="button"
      accessibilityLabel={name()}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        record();
        pressed.set(true);
      }}
      class="items-start text-[13px] leading-[20px]"
    >
      <Text>{name()}</Text>
    </View>
  );
}

export function SidebarGroupFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sidebarGroupStates.map(({ id, width, direction, label, defaultExpanded, rows }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SidebarGroup testID={id} storageKey={id} label={label} count={rows.length} defaultExpanded={defaultExpanded}>
            {rows.map((row, index) => <SidebarGroupRow id={`${id}-row-${index}`} {...row} />)}
          </SidebarGroup>
        </View>
      ))}
    </View>
  );
}

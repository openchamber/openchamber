import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MessageSelectionMark } from "../../src/ui/message-selection-mark";
import { messageSelectionMarkStates, selectionFixtureSession } from "../../src/ui/message-selection-mark.states";
import { probe } from "../probe";

const initialKeys = messageSelectionMarkStates.flatMap(({ props, selected }) =>
  selected && props.unitKey ? [props.unitKey] : [],
);

export function MessageSelectionMarkFixture() {
  const keys = signal(new Set(initialKeys));
  void showLocale("ar");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {messageSelectionMarkStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="h-9 ps-10" style={{ width, direction }}>
          <View class="relative flex-1">
            <MessageSelectionMark
              {...props}
              testID={id}
              selected={props.sessionId === selectionFixtureSession && props.unitKey ? keys().has(props.unitKey) : undefined}
              onToggle={(sessionId, unitKey) => {
                probe(`${id}:${sessionId}:${unitKey}`)();
                keys.update((current) => {
                  const next = new Set(current);
                  if (next.has(unitKey)) next.delete(unitKey);
                  else next.add(unitKey);
                  return next;
                });
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

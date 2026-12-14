import { host, platform, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { MessageExtraActionButtons } from "../../src/ui/message-extra-action-buttons";
import { messageExtraActionButtonsStates } from "../../src/ui/message-extra-action-buttons.states";
import { probe } from "../probe";

export function MessageExtraActionButtonsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="h-[400px] w-[472px] self-start items-start gap-4 bg-background px-4 pt-12 text-foreground antialiased">
      {messageExtraActionButtonsStates.map(({ id, width, direction, actions, open }) => (
        <View
          testID={`${id}-frame`}
          class="h-8 flex-row items-center justify-end"
          style={{ width, direction }}
          focusable={false}
          onPress={probe(`${id}-frame`)}
        >
          <MessageExtraActionButtons
            testID={id}
            defaultOpen={open && !host.params.initialClosed}
            actions={actions?.map((action) => ({
              id: action.id,
              label: action.label,
              icon: action.icon ? <Icon name={action.icon} class="size-3.5 text-muted-foreground" /> : null,
              onSelect: probe(`${id}-action-${action.id}`),
            }))}
          />
        </View>
      ))}
    </View>
  );
}

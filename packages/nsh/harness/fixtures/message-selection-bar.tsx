import { host, platform, signal, View } from "nsh";

import { MessageSelectionBar } from "../../src/ui/message-selection-bar";
import { MESSAGE_SELECTION_KEYS, MESSAGE_SELECTION_RECORDING, MESSAGE_SELECTION_RECORDING_ID, MESSAGE_SELECTION_SESSION, messageSelectionBarStates } from "../../src/ui/message-selection-bar.states";
import { probe } from "../probe";

const noop = () => undefined;

export function MessageSelectionBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = signal(true);
  const only = host.params.case;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {messageSelectionBarStates.filter(({ id }) => !only || id === only).map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MessageSelectionBar
            testID={id}
            {...props}
            selectedCount={selected() && props.sessionId === MESSAGE_SELECTION_SESSION ? MESSAGE_SELECTION_KEYS.length : 0}
            onEnd={() => {
              probe(`end:${id}`)();
              if (props.sessionId === MESSAGE_SELECTION_SESSION) selected.set(false);
            }}
            recording={id === MESSAGE_SELECTION_RECORDING_ID ? {
              view: MESSAGE_SELECTION_RECORDING,
              actions: { finish: noop, cancel: noop, retry: noop, discard: noop, acceptPartial: noop, subscribeLevel: () => noop },
            } : null}
            exportSelection={(kind) => {
              probe(`export:${id}:${kind}`)();
              return new Promise(() => undefined);
            }}
          />
        </View>
      ))}
    </View>
  );
}

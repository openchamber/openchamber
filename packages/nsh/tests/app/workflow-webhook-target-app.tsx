import "../../src/host/install";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import { SavedWorkflowWebhook } from "../../src/ui/saved-workflow-webhook";
import { savedWorkflowWebhookStates } from "../../src/ui/saved-workflow-webhook.states";

mount(() => {
  const state = savedWorkflowWebhookStates.find((entry) => entry.id === "saved-workflow-webhook-relay");
  const shown = signal("first");
  const rotated = signal("none");
  const reloaded = signal("none");
  effect(() => keymap.bind("f6", () => shown.set("second"), { when: "always", overFocused: true }));
  return (
    <View class="h-[600px] w-[480px] flex-col">
      <Text>{`shown:${shown()}`}</Text>
      <Text>{`rotated:${rotated()}`}</Text>
      <Text>{`reloaded:${reloaded()}`}</Text>
      {state ? <SavedWorkflowWebhook
        testID="webhook"
        directory={`/work/${shown()}`}
        name={shown()}
        trigger={state.trigger}
        webhook={state.webhook}
        rotateWebhook={async ({ directory, name }) => {
          rotated.set(`${directory}:${name}`);
          return {};
        }}
        reloadSavedWorkflows={async (directory) => reloaded.set(directory)}
      /> : null}
    </View>
  );
});

import { View } from "nsh";

import { SavedWorkflowWebhook, WebhookTriggerLine, WebhookWarning } from "../../src/ui/saved-workflow-webhook";
import {
  savedWorkflowWebhookStates,
  webhookTriggerLineStates,
  webhookWarningStates,
} from "../../src/ui/saved-workflow-webhook.states";
import { probe } from "../probe";

export function SavedWorkflowWebhookFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {webhookTriggerLineStates.map(({ id, width, direction, trigger }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WebhookTriggerLine testID={id} trigger={trigger} />
        </View>
      ))}
      {webhookWarningStates.map(({ id, width, direction, trigger }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WebhookWarning testID={id} trigger={trigger} />
        </View>
      ))}
      {savedWorkflowWebhookStates.map(({ id, width, direction, name, trigger, webhook }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SavedWorkflowWebhook
            testID={id}
            directory="/work/openchamber"
            name={name}
            trigger={trigger}
            webhook={webhook}
            copyText={async (value) => {
              probe(`${id}:copy:${value}`)();
              return { ok: true };
            }}
            rotateWebhook={async () => {
              probe(`${id}:rotate`)();
              return {};
            }}
            setWebhookSecret={async ({ secret }) => probe(`${id}:secret:${secret}`)()}
            registerWebhookOnGitHub={async () => {
              probe(`${id}:github`)();
              return { repository: "openchamber/openchamber" };
            }}
            reloadSavedWorkflows={async () => probe(`${id}:reload`)()}
          />
        </View>
      ))}
    </View>
  );
}

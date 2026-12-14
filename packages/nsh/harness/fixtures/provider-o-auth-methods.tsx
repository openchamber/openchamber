import { View } from "nsh";

import type { FormField, FormValue } from "@/lib/opencode/model";
import { ProviderOAuthMethods } from "../../src/ui/provider-o-auth-methods";
import type { ProviderOAuthHelpers, ProviderOAuthIntegrationClient } from "../../src/ui/provider-o-auth-methods";
import {
  autoAttempt,
  codeAttempt,
  FAILED_MESSAGE,
  failingAttempt,
  OAUTH_INTEGRATION,
  providerOAuthMethodsStates,
  ATTEMPT_TIME,
} from "../../src/ui/provider-o-auth-methods.states";
import { probe } from "../probe";

const location = { directory: "/fixture" };

const fixtureClient = (stateID: string): ProviderOAuthIntegrationClient => ({
  integration: {
    oauth: {
      connect: (input) => {
        probe(`${stateID}:connect:${input.methodID}`)();
        if (input.methodID === "pending") return new Promise(() => undefined);
        if (input.methodID === "code") return Promise.resolve({ location, data: codeAttempt });
        if (input.methodID === "fail") return Promise.resolve({ location, data: failingAttempt });
        return Promise.resolve({ location, data: autoAttempt });
      },
      status: (input) => (input.attemptID === failingAttempt.attemptID
        ? Promise.resolve({ location, data: { status: "failed" as const, message: FAILED_MESSAGE, time: ATTEMPT_TIME } })
        : Promise.resolve({ location, data: { status: "pending" as const, time: ATTEMPT_TIME } })),
      complete: (input) => {
        probe(`${stateID}:complete:${input.code ?? ""}`)();
        return Promise.resolve();
      },
      cancel: (input) => {
        probe(`${stateID}:cancel:${input.attemptID}`)();
        return Promise.resolve();
      },
    },
    connect: {
      external: () => new Promise(() => undefined),
    },
  },
});

const answerable = (field: FormField): field is Exclude<FormField, { type: "external" }> => field.type !== "external";

const fixtureHelpers: ProviderOAuthHelpers = {
  isAnswerableField: answerable,
  defaultFieldValues: () => ({}),
  firstUnansweredField: (fields, values) => fields.find((field) => "required" in field && field.required === true && !values[field.key]) ?? null,
  collectFieldAnswer: (fields, values) => {
    const answer: Record<string, FormValue> = {};
    for (const field of fields) if (values[field.key] !== undefined) answer[field.key] = values[field.key];
    return answer;
  },
  fieldLabel: (field) => field.title ?? field.key,
  describeOAuthError: (_error, translate, fallbackKey) => translate(fallbackKey),
  extractUserCode: (instructions) => /[A-Z0-9]{4}-[A-Z0-9]{4,5}/.exec(instructions)?.[0] ?? undefined,
  shouldOpenAuthorizationUrl: (providerId, url) => Boolean(url) && providerId !== "claude-code",
  loopbackCallbackMode: () => null,
  startMachineSignIn: () => Promise.reject(new Error("no machine")),
};

export function ProviderOAuthMethodsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerOAuthMethodsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProviderOAuthMethods
            testID={state.id}
            integrationId={OAUTH_INTEGRATION}
            methods={state.methods}
            autoStart={state.autoStart}
            showMethodLabels={state.showMethodLabels}
            showStartButton={state.showStartButton}
            connectLabel={state.connectLabel}
            onConnected={probe(`${state.id}:connected`)}
            onCancel={state.cancellable ? probe(`${state.id}:cancelled`) : undefined}
            onActiveChange={(active) => probe(`${state.id}:active:${active}`)()}
            integrationClient={fixtureClient(state.id)}
            oauth={fixtureHelpers}
          />
        </View>
      ))}
    </View>
  );
}

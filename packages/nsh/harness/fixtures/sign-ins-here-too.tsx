import { View } from "nsh";
import { createWebAPIs } from "@web/api";

import { SignInsHereToo } from "../../src/ui/sign-ins-here-too";
import { signInProviderDescriptors, signInsHereTooStates } from "../../src/ui/sign-ins-here-too.states";
import { probe } from "../probe";

export function SignInsHereTooFixture() {
  const api = createWebAPIs().sourceControl;
  const sourceControl = api ? {
    ...api,
    providers: async () => [],
    authInstances: async () => [],
    authStatus: async (identity: Parameters<typeof api.authStatus>[0]) => ({ ...identity, connected: false as const, status: "disconnected" as const }),
  } : null;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {signInsHereTooStates.map(({ id, width, direction, logins, mode }) => (
        <View testID={`${id}-frame`} style={{ width, direction }} class="flex-col">
          <SignInsHereToo
            testID={id}
            logins={logins}
            sourceControl={mode === "unsupported" ? null : sourceControl}
            providerDescriptor={(key) => signInProviderDescriptors.find(({ id: provider }) => provider === key)}
            providerRegistryStatus={mode === "loading" ? "loading" : "ready"}
            refresh={probe(`${id}:refresh`)}
            refreshSourceControl={probe(`${id}:refresh-source-control`)}
            startTrackerSignIn={mode === "unsupported" ? undefined : () => {
              probe(`${id}:start-tracker`)();
              return probe(`${id}:stop-tracker`);
            }}
            prepareOpenCodeSignIn={async ({ integrationId, methodId }) => {
              probe(`${id}:prepare:${integrationId}:${methodId}`)();
              if (mode === "pending") return new Promise(() => undefined);
              return undefined;
            }}
            onOpenSettings={(action) => probe(`${id}:settings:${JSON.stringify(action)}`)()}
          />
        </View>
      ))}
    </View>
  );
}

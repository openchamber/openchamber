import { host, platform, View } from "nsh";

import type { IntegrationConnection } from "@/lib/opencode/model";

import { ProviderAccounts } from "../../src/ui/provider-accounts";
import { providerAccountsStates } from "../../src/ui/provider-accounts.states";
import { probe } from "../probe";

const needsAuth = (connection: IntegrationConnection) => connection.status?.status === "needs_auth";

export function ProviderAccountsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {providerAccountsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProviderAccounts
            testID={state.id}
            connections={state.connections}
            activeId={state.activeId}
            unusedIds={new Set(state.unusedIds)}
            busyId={state.busyId}
            renewingId={state.renewingId}
            replacingId={state.replacingId}
            renewStates={state.renewStates}
            canSwitch={state.canSwitch}
            showActive={state.showActive}
            onActivate={(account) => probe(`${state.id}:onActivate:${account.id}`)()}
            onRename={(account, label) => probe(`${state.id}:onRename:${account.id}:${label}`)()}
            onRemove={(account) => probe(`${state.id}:onRemove:${account.id}`)()}
            onRenew={state.renew ? (account) => probe(`${state.id}:onRenew:${account.id}`)() : undefined}
            onReauthenticate={state.reauthenticate ? (account, methodID) => probe(`${state.id}:onReauthenticate:${account.id}:${methodID ?? ""}`)() : undefined}
            connectionNeedsAuth={needsAuth}
            openExternalUrl={(url) => probe(`${state.id}:openExternalUrl:${url}`)()}
          />
        </View>
      ))}
    </View>
  );
}

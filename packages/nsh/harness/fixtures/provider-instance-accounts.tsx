import { host, platform, signal, View } from "nsh";

import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t } from "../../src/lib/i18n";
import { ProviderInstanceAccounts } from "../../src/ui/provider-instance-accounts";
import type { SourceControlAuthEntry } from "../../src/ui/provider-instance-accounts";
import type { ProviderSettings } from "../../src/ui/source-control-instance-settings";
import {
  fakeProviderAccountsApi,
  providerInstanceAccountsStates,
  providerInstanceIdentities,
} from "../../src/ui/provider-instance-accounts.states";
import type { ProviderInstanceAccountsState } from "../../src/ui/provider-instance-accounts.states";
import { probe } from "../probe";

const COPY: ProviderSettings["copy"] = {
  notConnected: () => t("settings.sourceControl.provider.status.notConnected"),
  operationFailed: () => t("settings.sourceControl.instance.status.operationFailed"),
  tokenRejected: (provider) => t("settings.sourceControl.token.rejected", { provider }),
  tokenLabel: () => t("settings.sourceControl.token.label"),
  tokenInfo: () => t("settings.sourceControl.token.info"),
  createToken: () => t("settings.sourceControl.token.create"),
  tokenScopes: (scopes) => t("settings.sourceControl.token.scopes", { scopes }),
  deviceLabel: () => t("settings.sourceControl.device.label"),
  connect: (provider) => t("settings.sourceControl.actions.connect", { provider }),
  deviceWaiting: (provider) => t("settings.sourceControl.device.waiting", { provider }),
  openProvider: (provider) => t("settings.sourceControl.actions.openProvider", { provider }),
  cliLabel: (cli) => t("settings.sourceControl.cli.label", { cli }),
  cliInfo: (cli) => t("settings.sourceControl.cli.info", { cli }),
  enableCli: (cli) => t("settings.sourceControl.cli.enable", { cli }),
  disableCli: (cli) => t("settings.sourceControl.cli.disable", { cli }),
  useCli: (cli) => t("settings.sourceControl.cli.use", { cli }),
};

const providerSettings = (descriptor: SourceControlProviderDescriptor): ProviderSettings => ({
  copy: COPY,
  asksForUsername: descriptor.settings.fields.some((field) => field.kind === "username"),
  tokenCreationUrl: (instance) => (descriptor.auth.token?.createPath ? `${instance}${descriptor.auth.token.createPath}` : null),
});

function Accounts(props: { state: ProviderInstanceAccountsState }) {
  const { id, descriptor, identity, status } = props.state;
  const entry = signal<SourceControlAuthEntry>({ status, isLoading: false, hasChecked: true });
  const api = fakeProviderAccountsApi((name) => probe(`${id}:${name}`)());
  return (
    <ProviderInstanceAccounts
      testID={id}
      descriptor={descriptor}
      identity={identity}
      sourceControl={api}
      onSaved={probe(`${id}:saved`)}
      providerSettings={providerSettings}
      authEntry={entry()}
      identities={providerInstanceIdentities}
      identitiesError={() => null}
      refreshInstances={async () => providerInstanceIdentities}
      refreshStatus={async () => {
        const next = await api.authStatus(identity);
        entry.set({ status: next, isLoading: false, hasChecked: true });
        return next;
      }}
      setStatus={(_owner, next) => entry.set({ status: next, isLoading: false, hasChecked: true })}
      providerLabel={(providerId) => providerId}
      openExternalUrl={(url) => probe(`${id}:open:${url}`)()}
    />
  );
}

export function ProviderInstanceAccountsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerInstanceAccountsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Accounts state={state} />
        </View>
      ))}
    </View>
  );
}

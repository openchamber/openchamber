import type * as ProviderSettingsModule from "@/components/sections/openchamber/sourceControlProviderSettings";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { translate } from "../lib/i18n";

export type ProviderSettingsCopy = {
  notConnected: () => string;
  operationFailed: () => string;
  tokenRejected: (provider: string) => string;
  tokenLabel: () => string;
  tokenInfo: (scopes: string, provider: string) => string;
  createToken: () => string;
  tokenScopes: (scopes: string) => string;
  deviceLabel: () => string;
  connect: (provider: string) => string;
  deviceWaiting: (provider: string) => string;
  openProvider: (provider: string) => string;
  cliLabel: (cli: string) => string;
  cliInfo: (cli: string) => string;
  enableCli: (cli: string) => string;
  disableCli: (cli: string) => string;
  useCli: (cli: string) => string;
};

export type ProviderSettings = {
  copy: ProviderSettingsCopy;
  asksForUsername: boolean;
  tokenCreationUrl: (instance: string) => string | null;
};

export type InstanceSettingsModule = Pick<typeof ProviderSettingsModule, "providerSettingsCopy" | "asksForUsername" | "tokenCreationUrl">;

export function instanceSettings(module: InstanceSettingsModule, descriptor: SourceControlProviderDescriptor): ProviderSettings {
  const keys = module.providerSettingsCopy(descriptor);
  return {
    copy: {
      notConnected: () => translate(keys.notConnected),
      operationFailed: () => translate(keys.operationFailed),
      tokenRejected: (provider) => translate(keys.tokenRejected, { provider }),
      tokenLabel: () => translate(keys.tokenLabel),
      tokenInfo: (scopes, provider) => translate(keys.tokenInfo, { scopes, provider }),
      createToken: () => translate(keys.createToken),
      tokenScopes: (scopes) => translate(keys.tokenScopes, { scopes }),
      deviceLabel: () => translate(keys.deviceLabel),
      connect: (provider) => translate(keys.connect, { provider }),
      deviceWaiting: (provider) => translate(keys.deviceWaiting, { provider }),
      openProvider: (provider) => translate(keys.openProvider, { provider }),
      cliLabel: (cli) => translate(keys.cliLabel, { cli }),
      cliInfo: (cli) => translate(keys.cliInfo, { cli }),
      enableCli: (cli) => translate(keys.enableCli, { cli }),
      disableCli: (cli) => translate(keys.disableCli, { cli }),
      useCli: (cli) => translate(keys.useCli, { cli }),
    },
    asksForUsername: module.asksForUsername(descriptor),
    tokenCreationUrl: (instance) => module.tokenCreationUrl(descriptor, instance),
  };
}

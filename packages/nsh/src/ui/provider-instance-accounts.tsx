import { Text, View } from "nsh";

import type { SourceControlAPI } from "@/lib/api/types";
import { getManagedCredentialSourceLabelKey } from "@/lib/source-control/identity";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlAuthAccount, SourceControlAuthStatus, SourceControlIdentity } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DeviceFlowCode } from "./device-flow-code";
import { Input } from "./input/input";
import {
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SettingsChipGroup,
  SettingsFieldRow,
} from "./settings-section";
import { SourceControlAccountList } from "./source-control-account-list";
import type { ProviderSettings } from "./source-control-instance-settings";
import type { ConnectMethod } from "./provider-instance-accounts-model";
import { aliasesText, parseAliasesText, part } from "./provider-instance-accounts-model";
import { createInstanceAccounts } from "./provider-instance-accounts-state";

export type SourceControlAuthEntry = {
  status: SourceControlAuthStatus | null;
  isLoading: boolean;
  hasChecked: boolean;
};

export type ProviderAccountsAPI = Pick<
  SourceControlAPI,
  | "authInstances"
  | "authStatus"
  | "capabilities"
  | "authStart"
  | "authComplete"
  | "authSetToken"
  | "authSetSshUrl"
  | "setInstanceAliases"
  | "authDisconnect"
  | "authActivate"
  | "authSetCliDisabled"
>;

const INPUT_CLASS = "w-full min-w-0 @xl:w-[13.875rem] @xl:shrink";

export type ProviderInstanceAccountsProps = {
  descriptor: SourceControlProviderDescriptor;
  identity: SourceControlIdentity;
  sourceControl: ProviderAccountsAPI;
  onSaved?: () => void;
  providerSettings?: (descriptor: SourceControlProviderDescriptor) => ProviderSettings | null;
  authEntry?: SourceControlAuthEntry | null;
  identities?: readonly SourceControlIdentity[];
  identitiesError?: () => string | null;
  refreshInstances?: (sourceControl: ProviderAccountsAPI, options?: { force?: boolean }) => Promise<SourceControlIdentity[]>;
  refreshStatus?: (
    sourceControl: ProviderAccountsAPI,
    identity: SourceControlIdentity,
    options?: { force?: boolean },
  ) => Promise<SourceControlAuthStatus | null>;
  setStatus?: (identity: SourceControlIdentity, status: SourceControlAuthStatus | null) => void;
  providerLabel?: (providerId: string) => string;
  openExternalUrl?: (url: string) => Promise<void> | void;
  first?: boolean;
  last?: boolean;
  testID?: string;
};

export function ProviderInstanceAccounts(props: ProviderInstanceAccountsProps) {
  const connections = createInstanceAccounts(props);
  const {
    settings, tokenRejected, provider, ownerProviderId, ownerLabel, operationFailed, capabilitiesFailed, status, accounts,
    serviceLogin, cli, serviceOnly, connected, method, flow, isAddingAccount, busy, capabilitiesAttempt, takesSshUrl, sshUrlInvalid,
    sshUrlFailed, sshUrl, saveSshUrl, savingSshUrl, takesAliases, aliasError, aliases, saveAliases, savingAliases, storedAliasesText,
    cliName, switchToAccount, toggleCli, removeAccount, connectMethods, showConnectionMethods, chosenMethod, startDeviceFlow,
    openExternal, cancelAddAccount, needsUsername, username, scopes, createTokenUrl, token, saveToken, sshUrlConfirm,
  } = connections;

  const copy = () => settings()?.copy;

  const statusMessage = (): string | null => {
    const texts = copy();
    if (props.authEntry?.isLoading) return t("settings.sourceControl.status.checking");
    if (!texts) return null;
    if (tokenRejected()) return texts.tokenRejected(provider());
    if (ownerProviderId()) return t("settings.sourceControl.instance.otherProvider", { provider: ownerLabel() });
    if (operationFailed() || capabilitiesFailed() || status()?.status === "unreachable") return texts.operationFailed();
    if (accounts().length > 0) return null;
    return serviceLogin()?.hint ?? texts.notConnected();
  };

  const unreachable = () => capabilitiesFailed() || status()?.status === "unreachable";
  const showCli = () => {
    const current = cli();
    return (
      !serviceOnly() &&
      props.descriptor.auth.methods.includes("cli") &&
      current !== undefined &&
      (current.disabled || current.active || (connected() && current.available)) &&
      (current.disabled || !accounts().some((account) => account.source === "cli"))
    );
  };

  const hasConnectContent = () => Boolean(method() || flow() || isAddingAccount());

  return (
    <View testID={props.testID} class={`gap-3 ${props.first === false ? "pt-4" : ""} ${props.last === false ? "pb-4" : ""}`}>
      <View class="flex items-start justify-between gap-4">
        <View class="min-w-0">
          <Text testID={part(props.testID, "instance")} class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">
            {props.identity.instance.replace(/^https?:\/\//, "")}
          </Text>
          <If when={statusMessage()}>
            <Text testID={part(props.testID, "status")} class="mt-0.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {statusMessage()}
            </Text>
          </If>
        </View>
        <If when={unreachable()}>
          <Button
            testID={part(props.testID, "retry")}
            size="sm"
            variant="outline"
            disabled={busy() || props.authEntry?.isLoading === true}
            onPress={() => capabilitiesAttempt.set(capabilitiesAttempt() + 1)}
            label={t("sessionAuth.error.retry")}
          />
        </If>
      </View>

      <If when={takesSshUrl()}>
        <SettingsFieldRow
          label={t("settings.sourceControl.field.sshUrl.label")}
          info={t("settings.sourceControl.field.sshUrl.info")}
          description={
            sshUrlInvalid()
              ? t("settings.sourceControl.field.sshUrl.invalid")
              : sshUrlFailed()
                ? (copy()?.operationFailed() ?? "")
                : undefined
          }
        >
          <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
            <Input
              testID={part(props.testID, "ssh-url")}
              class={INPUT_CLASS}
              value={sshUrl()}
              onChange={(value) => sshUrl.set(value)}
              placeholder={t("settings.sourceControl.field.sshUrl.placeholder")}
              label={t("settings.sourceControl.field.sshUrl.label")}
            />
            <Button
              testID={part(props.testID, "ssh-url-save")}
              class="w-full @xl:w-auto"
              size="sm"
              onPress={() => void saveSshUrl()}
              disabled={busy() || savingSshUrl() || sshUrl().trim() === (props.identity.instanceSshUrl ?? "")}
              label={t("settings.common.actions.saveChanges")}
            />
          </View>
        </SettingsFieldRow>
      </If>

      <If when={takesAliases()}>
        <SettingsFieldRow
          label={t("settings.sourceControl.field.aliases.label")}
          info={t("settings.sourceControl.field.aliases.info")}
          description={(() => {
            const error = aliasError();
            if (error === "failed") return (copy()?.operationFailed() ?? "");
            if (error?.reason === "taken") return t("settings.sourceControl.field.aliases.taken", { alias: aliasesText([error.alias]) });
            if (error?.reason === "invalid") return t("settings.sourceControl.field.aliases.invalid", { alias: error.alias });
            return undefined;
          })()}
        >
          <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
            <Input
              testID={part(props.testID, "aliases")}
              class={INPUT_CLASS}
              value={aliases()}
              onChange={(value) => aliases.set(value)}
              placeholder={t("settings.sourceControl.field.aliases.placeholder")}
              label={t("settings.sourceControl.field.aliases.label")}
            />
            <Button
              testID={part(props.testID, "aliases-save")}
              class="w-full @xl:w-auto"
              size="sm"
              onPress={() => void saveAliases()}
              disabled={busy() || savingAliases() || parseAliasesText(aliases()).join(", ") === storedAliasesText()}
              label={t("settings.common.actions.saveChanges")}
            />
          </View>
        </SettingsFieldRow>
      </If>

      <If when={accounts().length > 0 && settings()}>
        <View testID={part(props.testID, "accounts")}>
          <SourceControlAccountList
            accounts={accounts()}
            avatarAlt={(name: string) => name}
            currentLabel={t("settings.sourceControl.accounts.inUse")}
            sourceLabel={(account: SourceControlAuthAccount) =>
              account.source === "cli"
                ? serviceLogin()
                  ? provider()
                  : (copy()?.cliLabel(cliName()) ?? "")
                : t(getManagedCredentialSourceLabelKey(account.source))
            }
            statusLabel={(account: SourceControlAuthAccount) =>
              account.status === "valid" ? null : t("settings.sourceControl.accounts.needsAuthentication")
            }
            renderActions={(account: SourceControlAuthAccount) =>
              serviceOnly() && account.source === "cli" ? null : (
                <>
                  <If when={account.status === "invalid" && account.source !== "cli"}>
                    <Button
                      testID={part(props.testID, `reauthenticate-${account.id}`)}
                      size="sm"
                      variant="outline"
                      onPress={() => isAddingAccount.set(true)}
                      disabled={busy()}
                      label={t("settings.sourceControl.actions.reauthenticate")}
                    />
                  </If>
                  <If when={account.source === "cli" && !account.current}>
                    <Button
                      testID={part(props.testID, `use-cli-${account.id}`)}
                      size="sm"
                      variant="outline"
                      onPress={() => void switchToAccount(account.id)}
                      disabled={busy()}
                      label={(copy()?.useCli(cliName()) ?? "")}
                    />
                  </If>
                  <Button
                    testID={part(props.testID, `remove-${account.id}`)}
                    size="sm"
                    variant="ghost"
                    onPress={() => void (account.source === "cli" ? toggleCli() : removeAccount(account.id))}
                    disabled={busy()}
                    label={
                      account.source === "cli"
                        ? (copy()?.disableCli(cliName()) ?? "")
                        : t("settings.sourceControl.actions.remove")
                    }
                  />
                </>
              )
            }
          />
        </View>
      </If>

      <If when={connected() && connectMethods().length > 0 && !isAddingAccount()}>
        <View class="flex-row">
          <Button
            testID={part(props.testID, "add-account")}
            size="sm"
            variant="outline"
            onPress={() => isAddingAccount.set(true)}
            disabled={busy()}
            label={t("settings.github.page.actions.addAccount")}
          />
        </View>
      </If>

      <If when={showConnectionMethods() && settings() && (hasConnectContent() || (props.last === false && !showCli()))}>
        <View testID={part(props.testID, "connect")} class={SETTINGS_FIELDS_STACK_CLASS}>
          <If when={connectMethods().length > 1 && !flow()}>
            <SettingsFieldRow label={t("settings.sourceControl.method.label")}>
              <SettingsChipGroup
                testID={part(props.testID, "method")}
                accessibilityLabel={t("settings.sourceControl.method.label")}
                value={method() ?? connectMethods()[0]}
                options={connectMethods().map((value) => ({
                  value,
                  label: (value === "device" ? copy()?.deviceLabel() : copy()?.tokenLabel()) ?? "",
                }))}
                onChange={(value: ConnectMethod) => chosenMethod.set(value)}
              />
            </SettingsFieldRow>
          </If>
          <If when={method() === "device" && !flow()}>
            <SettingsFieldRow label={(copy()?.deviceLabel() ?? "")}>
              <View class="flex-row">
                <Button
                  testID={part(props.testID, "connect-device")}
                  size="sm"
                  onPress={() => void startDeviceFlow()}
                  disabled={busy()}
                  label={(copy()?.connect(provider()) ?? "")}
                />
              </View>
            </SettingsFieldRow>
          </If>
          <If when={flow()}>
            <DeviceFlowCode
              code={flow()?.userCode ?? ""}
              description={(copy()?.deviceWaiting(provider()) ?? "")}
              openLabel={(copy()?.openProvider(provider()) ?? "")}
              onOpen={() => {
                const current = flow();
                if (current) void openExternal(current.verificationUriComplete || current.verificationUri);
              }}
              onCancel={cancelAddAccount}
            />
          </If>
          <If when={method() === "pat" && !flow() && needsUsername()}>
            <SettingsFieldRow
              label={t("settings.sourceControl.field.username.label")}
              info={t("settings.sourceControl.field.username.info", { provider: provider() })}
            >
              <View class={SETTINGS_CONTROL_CLUSTER_CLASS}>
                <Input
                  testID={part(props.testID, "username")}
                  class={INPUT_CLASS}
                  value={username()}
                  onChange={(value) => username.set(value)}
                  label={t("settings.sourceControl.field.username.label")}
                />
              </View>
            </SettingsFieldRow>
          </If>
          <If when={method() === "pat" && !flow()}>
            <SettingsFieldRow
              label={(copy()?.tokenLabel() ?? "")}
              info={(copy()?.tokenInfo(scopes(), provider()) ?? "")}
              description={
                createTokenUrl() || scopes() ? (
                  <View class="flex flex-col items-start gap-0.5">
                    <If when={createTokenUrl()}>
                      <Button
                        testID={part(props.testID, "create-token")}
                        size="xs"
                        variant="link"
                        class="h-auto p-0"
                        onPress={() => {
                          const url = createTokenUrl();
                          if (url) void openExternal(url);
                        }}
                        label={(copy()?.createToken() ?? "")}
                      />
                    </If>
                    <If when={scopes()}>
                      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                        {(copy()?.tokenScopes(scopes()) ?? "")}
                      </Text>
                    </If>
                  </View>
                ) : undefined
              }
            >
              <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
                <Input
                  testID={part(props.testID, "token")}
                  class={INPUT_CLASS}
                  masked
                  value={token()}
                  onChange={(value) => token.set(value)}
                  label={(copy()?.tokenLabel() ?? "")}
                />
                <Button
                  testID={part(props.testID, "token-save")}
                  class="w-full @xl:w-auto"
                  size="sm"
                  onPress={() => void saveToken()}
                  disabled={busy() || !token().trim() || (needsUsername() && !username().trim())}
                  label={t("settings.common.actions.saveChanges")}
                />
              </View>
            </SettingsFieldRow>
          </If>
          <If when={isAddingAccount() && !flow()}>
            <View class="flex-row justify-end">
              <Button
                testID={part(props.testID, "cancel-add")}
                size="sm"
                variant="ghost"
                onPress={cancelAddAccount}
                disabled={busy()}
                label={t("settings.common.actions.cancel")}
              />
            </View>
          </If>
        </View>
      </If>

      <If when={showCli() && settings()}>
        <View>
          <SettingsFieldRow
            label={(copy()?.cliLabel(cliName()) ?? "")}
            info={(copy()?.cliInfo(cliName()) ?? "")}
          >
            <View class="flex-row">
              <Button
                testID={part(props.testID, "toggle-cli")}
                size="sm"
                variant="outline"
                onPress={() => void toggleCli()}
                disabled={busy()}
                label={
                  cli()?.disabled
                    ? (copy()?.enableCli(cliName()) ?? "")
                    : (copy()?.disableCli(cliName()) ?? "")
                }
              />
            </View>
          </SettingsFieldRow>
        </View>
      </If>
      {sshUrlConfirm.dialog}
    </View>
  );
}

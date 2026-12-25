import { cleanup, computed, effect, openUrl, signal, Text, untracked, View } from "nsh";

import type { SourceControlAPI } from "@/lib/api/types";
import { SourceControlInstanceAliasError, SourceControlInstanceOtherProviderError } from "@/lib/api/types";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { getManagedCredentialSourceLabelKey } from "@/lib/source-control/identity";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type {
  SourceControlAuthAccount,
  SourceControlAuthStatus,
  SourceControlCapabilities,
  SourceControlDeviceFlowStart,
  SourceControlIdentity,
} from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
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

type ConnectMethod = "device" | "pat";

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

const INPUT_CLASS = "w-full min-w-0 @xl:w-[222px] @xl:shrink";

export type ProviderInstanceAccountsProps = {
  descriptor: SourceControlProviderDescriptor;
  identity: SourceControlIdentity;
  sourceControl: ProviderAccountsAPI;
  onSaved?: () => void;
  providerSettings?: (descriptor: SourceControlProviderDescriptor) => ProviderSettings;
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

const aliasesText = (aliases: readonly string[] | undefined): string =>
  (aliases ?? []).map((alias) => alias.replace(/^https:\/\//, "")).join(", ");

const parseAliasesText = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export function ProviderInstanceAccounts(props: ProviderInstanceAccountsProps) {
  const sshUrlConfirm = useConfirmDialog({ cancel: t("settings.common.actions.cancel") }, part(props.testID, "ssh-confirm"));
  const settings = () => props.providerSettings?.(props.descriptor) ?? null;
  const provider = () => props.descriptor.label;
  const serviceLogin = () => props.descriptor.auth.login;
  const serviceOnly = () => Boolean(serviceLogin() && !props.descriptor.auth.methods.includes("pat"));
  const cliName = () => props.descriptor.auth.cliName ?? props.descriptor.label;
  const refreshInstances = (options?: { force?: boolean }) =>
    props.refreshInstances?.(props.sourceControl, options) ?? Promise.resolve<SourceControlIdentity[]>([]);
  const refreshStatus = (options?: { force?: boolean }) =>
    props.refreshStatus?.(props.sourceControl, props.identity, options) ?? Promise.resolve(null);
  const openExternal = async (url: string): Promise<void> => {
    if (props.openExternalUrl) await props.openExternalUrl(url);
    else await openUrl(url);
  };

  const capabilities = signal<SourceControlCapabilities | null>(null);
  const capabilitiesFailed = signal(false);
  const capabilitiesAttempt = signal(0);
  const flow = signal<SourceControlDeviceFlowStart | null>(null);
  const pollDelayMs = signal(0);
  const pollAttempt = signal(0);
  const token = signal("");
  const username = signal("");
  const sshUrl = signal(props.identity.instanceSshUrl ?? "");
  const sshUrlFailed = signal(false);
  const sshUrlInvalid = signal(false);
  const savingSshUrl = signal(false);
  const takesSshUrl = () => props.descriptor.settings.fields.some((field) => field.id === "sshUrl");
  const aliases = signal(aliasesText(props.identity.instanceAliases));
  const aliasError = signal<{ reason: "invalid" | "taken"; alias: string } | "failed" | null>(null);
  const savingAliases = signal(false);
  const defaultInstances = () =>
    props.descriptor.instances.defaultInstances ??
    (props.descriptor.instances.defaultInstance ? [props.descriptor.instances.defaultInstance] : []);
  const takesAliases = () =>
    !defaultInstances().includes(props.identity.instance) &&
    (props.identities ?? []).some((known) => known.provider === props.identity.provider && known.instance === props.identity.instance);
  const needsUsername = () => settings()?.asksForUsername ?? false;
  const isAddingAccount = signal(false);
  const chosenMethod = signal<ConnectMethod | null>(null);
  const busy = signal(false);
  const operationFailed = signal(false);
  const tokenRejected = signal(false);
  const ownerProviderId = signal<string | null>(null);
  let flowRuntimeKey = "";
  let runtimeGeneration = 0;
  const captureRuntime = () => {
    const runtimeKey = getRuntimeKey();
    const generation = runtimeGeneration;
    return () => generation === runtimeGeneration && runtimeKey === getRuntimeKey();
  };
  const status = () => props.authEntry?.status ?? null;
  const accounts = () => status()?.accounts ?? [];
  const cli = () => {
    const current = status();
    return current && "cli" in current ? current.cli : undefined;
  };

  const stopFlow = () => {
    flowRuntimeKey = "";
    flow.set(null);
    pollDelayMs.set(0);
  };

  const unsubscribe = subscribeRuntimeEndpointWillChange(() => {
    runtimeGeneration += 1;
    stopFlow();
  });
  cleanup(() => {
    runtimeGeneration += 1;
    unsubscribe();
  });

  const identityKey = computed(() => `${props.identity.provider}\u0000${props.identity.instance}`);
  const storedSshUrl = computed(() => props.identity.instanceSshUrl ?? "");
  effect(() => {
    void identityKey();
    stopFlow();
  });
  effect(() => {
    void identityKey();
    sshUrl.set(storedSshUrl());
    sshUrlFailed.set(false);
    sshUrlInvalid.set(false);
  });
  const storedAliasesText = computed(() => aliasesText(props.identity.instanceAliases));
  effect(() => {
    void identityKey();
    aliases.set(storedAliasesText());
    aliasError.set(null);
  });

  effect(() => {
    void capabilitiesAttempt();
    const identity = props.identity;
    const api = props.sourceControl;
    let cancelled = false;
    const isCurrentRuntime = captureRuntime();
    capabilitiesFailed.set(false);
    const options = serviceLogin() ? { force: true } : undefined;
    void untracked(() => Promise.all([api.capabilities(identity), refreshStatus(options)]))
      .then(([nextCapabilities]) => {
        if (!cancelled && isCurrentRuntime()) capabilities.set(nextCapabilities);
      })
      .catch(() => {
        if (!cancelled && isCurrentRuntime()) capabilitiesFailed.set(true);
      });
    return () => {
      cancelled = true;
    };
  });

  effect(() => {
    const current = flow();
    const delay = pollDelayMs();
    void pollAttempt();
    if (!current || delay <= 0) return;

    const poll = async () => {
      const isCurrentRuntime = captureRuntime();
      if (flowRuntimeKey !== getRuntimeKey()) {
        stopFlow();
        return;
      }
      try {
        const result = await props.sourceControl.authComplete(props.identity, current.flowId);
        if (!isCurrentRuntime() || flowRuntimeKey !== getRuntimeKey()) return;
        if (result.status === "connected") {
          stopFlow();
          isAddingAccount.set(false);
          await refreshStatus({ force: true });
          if (!isCurrentRuntime()) return;
          await refreshInstances({ force: true });
          if (!isCurrentRuntime()) return;
          props.onSaved?.();
          operationFailed.set(false);
          return;
        }
        if (result.status === "pending") {
          pollDelayMs.set((result.slowDown ? delay + 5_000 : delay) || 5_000);
          pollAttempt.set(pollAttempt() + 1);
          return;
        }
        stopFlow();
        operationFailed.set(true);
      } catch {
        if (isCurrentRuntime() && flowRuntimeKey === getRuntimeKey()) pollAttempt.set(pollAttempt() + 1);
      }
    };

    const timer = setTimeout(() => {
      void poll();
    }, delay);
    return () => clearTimeout(timer);
  });

  const resetFeedback = () => {
    operationFailed.set(false);
    tokenRejected.set(false);
    ownerProviderId.set(null);
  };

  const startDeviceFlow = async () => {
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    resetFeedback();
    try {
      const nextFlow = await props.sourceControl.authStart(props.identity);
      if (!isCurrentRuntime()) return;
      flowRuntimeKey = getRuntimeKey();
      flow.set(nextFlow);
      pollAttempt.set(0);
      pollDelayMs.set(Math.max(1, nextFlow.interval) * 1_000);
      await openExternal(nextFlow.verificationUriComplete || nextFlow.verificationUri);
    } catch {
      if (isCurrentRuntime()) operationFailed.set(true);
    } finally {
      if (isCurrentRuntime()) busy.set(false);
    }
  };

  const saveToken = async () => {
    if (!token().trim() || (needsUsername() && !username().trim())) return;
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    resetFeedback();
    try {
      const nextStatus = needsUsername()
        ? await props.sourceControl.authSetToken(props.identity, token().trim(), { username: username().trim() })
        : await props.sourceControl.authSetToken(props.identity, token().trim());
      if (!isCurrentRuntime()) return;
      props.setStatus?.(props.identity, nextStatus);
      token.set("");
      username.set("");
      isAddingAccount.set(false);
      await refreshStatus({ force: true });
      if (!isCurrentRuntime()) return;
      await refreshInstances({ force: true });
      if (!isCurrentRuntime()) return;
      props.onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      if (error instanceof Error && "code" in error && error.code === "INVALID_TOKEN") tokenRejected.set(true);
      else if (error instanceof SourceControlInstanceOtherProviderError) ownerProviderId.set(error.provider);
      else operationFailed.set(true);
    } finally {
      if (isCurrentRuntime()) busy.set(false);
    }
  };

  const saveSshUrl = async () => {
    if (!takesSshUrl()) return;
    if (!sshUrl().trim() && props.identity.instanceSshUrl) {
      const confirmed = await sshUrlConfirm.confirm({
        title: t("settings.sourceControl.field.sshUrl.clearTitle"),
        message: t("settings.sourceControl.field.sshUrl.clearMessage"),
        action: t("settings.sourceControl.field.sshUrl.clearAction"),
        destructive: true,
      });
      if (!confirmed) return;
    }
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    savingSshUrl.set(true);
    sshUrlFailed.set(false);
    sshUrlInvalid.set(false);
    try {
      await props.sourceControl.authSetSshUrl(props.identity, sshUrl().trim() || null);
      if (!isCurrentRuntime()) return;
      await refreshInstances({ force: true });
      if (!isCurrentRuntime()) return;
      props.onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      if (error instanceof Error && "code" in error && error.code === "INVALID_SSH_URL") sshUrlInvalid.set(true);
      else sshUrlFailed.set(true);
    } finally {
      if (isCurrentRuntime()) {
        busy.set(false);
        savingSshUrl.set(false);
      }
    }
  };

  const saveAliases = async () => {
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    savingAliases.set(true);
    aliasError.set(null);
    try {
      await props.sourceControl.setInstanceAliases(props.identity, parseAliasesText(aliases()));
      if (!isCurrentRuntime()) return;
      await refreshInstances({ force: true });
      if (!isCurrentRuntime()) return;
      if (props.identitiesError?.()) {
        aliasError.set("failed");
        return;
      }
      props.onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      aliasError.set(error instanceof SourceControlInstanceAliasError ? { reason: error.reason, alias: error.alias } : "failed");
    } finally {
      if (isCurrentRuntime()) {
        busy.set(false);
        savingAliases.set(false);
      }
    }
  };

  const removeAccount = async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    resetFeedback();
    try {
      await props.sourceControl.authDisconnect(props.identity, accountId);
      if (!isCurrentRuntime()) return;
      await refreshStatus({ force: true });
      if (!isCurrentRuntime()) return;
      await refreshInstances({ force: true });
    } catch {
      if (isCurrentRuntime()) operationFailed.set(true);
    } finally {
      if (isCurrentRuntime()) busy.set(false);
    }
  };

  const switchToAccount = async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    resetFeedback();
    try {
      const nextStatus = await props.sourceControl.authActivate(props.identity, accountId);
      if (!isCurrentRuntime()) return;
      props.setStatus?.(props.identity, nextStatus);
      const instances = await refreshInstances({ force: true });
      if (!isCurrentRuntime()) return;
      if (instances.some((item) => item.provider === props.identity.provider && item.instance === props.identity.instance)) {
        props.onSaved?.();
      }
    } catch {
      if (isCurrentRuntime()) operationFailed.set(true);
    } finally {
      if (isCurrentRuntime()) busy.set(false);
    }
  };

  const toggleCli = async () => {
    const current = cli();
    if (!current) return;
    const isCurrentRuntime = captureRuntime();
    busy.set(true);
    resetFeedback();
    try {
      await props.sourceControl.authSetCliDisabled(props.identity, !current.disabled);
      if (!isCurrentRuntime()) return;
      await refreshStatus({ force: true });
    } catch {
      if (isCurrentRuntime()) operationFailed.set(true);
    } finally {
      if (isCurrentRuntime()) busy.set(false);
    }
  };

  const cancelAddAccount = () => {
    isAddingAccount.set(false);
    flow.set(null);
    pollDelayMs.set(0);
    pollAttempt.set(0);
    token.set("");
    username.set("");
    resetFeedback();
  };

  const connectMethods = (): ConnectMethod[] => {
    const available = capabilities()?.authenticationMethods;
    return props.descriptor.auth.methods.filter(
      (method): method is ConnectMethod => (method === "device" || method === "pat") && Boolean(available?.[method].available),
    );
  };
  const accountMethod = (): ConnectMethod | null =>
    accounts().some((account) => account.source === "pat")
      ? "pat"
      : accounts().some((account) => account.source === "oauth")
        ? "device"
        : null;
  const method = (): ConnectMethod | null => {
    const methods = connectMethods();
    const chosen = chosenMethod();
    if (chosen && methods.includes(chosen)) return chosen;
    const fromAccount = accountMethod();
    return fromAccount && methods.includes(fromAccount) ? fromAccount : methods[0] ?? null;
  };
  const scopes = () => props.descriptor.auth.token?.scopes.join(", ") ?? "";
  const createTokenUrl = () => settings()?.tokenCreationUrl(props.identity.instance) ?? null;
  const connected = () => accounts().length > 0;
  const showConnectionMethods = () => !connected() || isAddingAccount();
  const ownerLabel = () => {
    const id = ownerProviderId();
    return id ? props.providerLabel?.(id) ?? id : "";
  };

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

import { cleanup, computed, effect, signal, untracked } from "nsh";

import { SourceControlInstanceAliasError, SourceControlInstanceOtherProviderError } from "@/lib/api/types";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import type { SourceControlCapabilities, SourceControlDeviceFlowStart, SourceControlIdentity } from "@/lib/source-control/types";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { useConfirmDialog } from "./confirm-dialog";
import type { ProviderInstanceAccountsProps } from "./provider-instance-accounts";
import { aliasesText, parseAliasesText, part, type ConnectMethod } from "./provider-instance-accounts-model";

export function createInstanceAccounts(props: ProviderInstanceAccountsProps) {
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

  return {
    settings, tokenRejected, provider, ownerProviderId, ownerLabel, operationFailed, capabilitiesFailed, status, accounts,
    serviceLogin, cli, serviceOnly, connected, method, flow, isAddingAccount, busy, capabilitiesAttempt, takesSshUrl, sshUrlInvalid,
    sshUrlFailed, sshUrl, saveSshUrl, savingSshUrl, takesAliases, aliasError, aliases, saveAliases, savingAliases, storedAliasesText,
    cliName, switchToAccount, toggleCli, removeAccount, connectMethods, showConnectionMethods, chosenMethod, startDeviceFlow,
    openExternal, cancelAddAccount, needsUsername, username, scopes, createTokenUrl, token, saveToken, sshUrlConfirm,
  };
}

export type InstanceAccounts = ReturnType<typeof createInstanceAccounts>;

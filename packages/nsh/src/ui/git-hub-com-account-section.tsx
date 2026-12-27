import { cleanup, effect, signal, Text, untracked, View } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { SourceControlDeviceFlowStart } from "@/lib/api/types";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { GITHUB_SOURCE_CONTROL_IDENTITY } from "@/lib/source-control/identity";
import type { SourceControlAuthStatus, SourceControlIdentity } from "@/lib/source-control/types";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { DeviceFlowCode } from "./device-flow-code";
import { SettingsFieldRow } from "./settings-section";
import { SourceControlAccountList } from "./source-control-account-list";
import { toast } from "./toast";

type SourceControl = NonNullable<ReturnType<typeof getRegisteredRuntimeAPIs>>["sourceControl"];

export type GitHubAuthEntry = { status: SourceControlAuthStatus | null; isLoading: boolean; hasChecked: boolean };

export type GitHubComAccountSectionProps = {
  authEntry?: GitHubAuthEntry;
  refreshStatus?: (
    sourceControl: SourceControl,
    identity: SourceControlIdentity,
    options?: { force?: boolean },
  ) => Promise<SourceControlAuthStatus | null | void>;
  refreshInstances?: (sourceControl: SourceControl, options?: { force?: boolean }) => Promise<SourceControlIdentity[] | void>;
  setStatus?: (identity: SourceControlIdentity, status: SourceControlAuthStatus | null) => void;
  openExternalUrl?: (url: string) => Promise<void>;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function GitHubComAccountSection(props: GitHubComAccountSectionProps) {
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const isBusy = signal(false);
  const flow = signal<SourceControlDeviceFlowStart | null>(null);
  const pollIntervalMs = signal<number | null>(null);
  const pollAttempt = signal(0);
  let flowRuntimeKey = "";
  let runtimeGeneration = 0;
  const id = props.testID;

  const entry = () => props.authEntry;
  const isLoading = () => entry()?.isLoading ?? false;
  const hasChecked = () => entry()?.hasChecked ?? false;

  const captureRuntime = () => {
    const runtimeKey = getRuntimeKey();
    const generation = runtimeGeneration;
    return () => generation === runtimeGeneration && runtimeKey === getRuntimeKey();
  };
  const openExternal = async (url: string) => {
    if (props.openExternalUrl) await props.openExternalUrl(url);
    else await openUrl(url);
  };
  const stopFlow = () => {
    flowRuntimeKey = "";
    flow.set(null);
    pollIntervalMs.set(null);
  };
  const refreshStatus = (options?: { force?: boolean }) =>
    sourceControl ? props.refreshStatus?.(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY, options) : undefined;

  const unsubscribe = subscribeRuntimeEndpointWillChange(() => {
    runtimeGeneration += 1;
    isBusy.set(false);
    stopFlow();
  });
  cleanup(() => {
    runtimeGeneration += 1;
    unsubscribe();
  });

  effect(() => {
    if (hasChecked() || !sourceControl) return;
    untracked(() => {
      void Promise.resolve(refreshStatus()).catch(() => undefined);
    });
  });

  const startConnect = async () => {
    const isCurrentRuntime = captureRuntime();
    isBusy.set(true);
    try {
      if (!sourceControl) return;
      const payload = await sourceControl.authStart(GITHUB_SOURCE_CONTROL_IDENTITY);
      if (!isCurrentRuntime()) return;
      flowRuntimeKey = getRuntimeKey();
      flow.set(payload);
      pollAttempt.set(0);
      pollIntervalMs.set(Math.max(1, payload.interval) * 1000);
      void openExternal(payload.verificationUriComplete || payload.verificationUri);
    } catch {
      if (isCurrentRuntime()) toast.error(t("settings.github.page.toast.startConnectFailed"));
    } finally {
      if (isCurrentRuntime()) isBusy.set(false);
    }
  };

  effect(() => {
    const current = flow();
    const interval = pollIntervalMs();
    void pollAttempt();
    if (!current?.flowId || !interval) return;
    const poll = async () => {
      const isCurrentRuntime = captureRuntime();
      if (flowRuntimeKey !== getRuntimeKey()) {
        stopFlow();
        return;
      }
      try {
        if (!sourceControl) throw new Error("unavailable");
        const result = await sourceControl.authComplete(GITHUB_SOURCE_CONTROL_IDENTITY, current.flowId);
        if (!isCurrentRuntime() || flowRuntimeKey !== getRuntimeKey()) return;
        if (result.status === "connected") {
          stopFlow();
          await refreshStatus({ force: true });
          if (!isCurrentRuntime()) return;
          await props.refreshInstances?.(sourceControl, { force: true });
          if (!isCurrentRuntime()) return;
          toast.success(t("settings.github.page.toast.connected"));
          return;
        }
        if (result.status === "pending" && result.slowDown) {
          const previous = pollIntervalMs();
          pollIntervalMs.set(previous ? previous + 5000 : 5000);
        }
        if (result.status === "pending") pollAttempt.set(pollAttempt() + 1);
        if (result.status === "error") {
          toast.error(result.message || t("settings.github.page.toast.authorizationFailed"));
          stopFlow();
        }
      } catch {
        if (isCurrentRuntime() && flowRuntimeKey === getRuntimeKey()) pollAttempt.set(pollAttempt() + 1);
      }
    };
    const timer = setTimeout(() => void poll(), interval);
    return () => clearTimeout(timer);
  });

  const withBusy = async (run: (control: SourceControl, isCurrentRuntime: () => boolean) => Promise<void>, failure: () => void) => {
    const isCurrentRuntime = captureRuntime();
    isBusy.set(true);
    try {
      if (!sourceControl) return;
      await run(sourceControl, isCurrentRuntime);
    } catch {
      if (isCurrentRuntime()) failure();
    } finally {
      if (isCurrentRuntime()) isBusy.set(false);
    }
  };

  const toggleGhCli = (disabled: boolean) =>
    withBusy(
      async (control, isCurrentRuntime) => {
        await control.authSetCliDisabled(GITHUB_SOURCE_CONTROL_IDENTITY, disabled);
        if (!isCurrentRuntime()) return;
        await refreshStatus({ force: true });
        if (!isCurrentRuntime()) return;
        toast.success(disabled ? t("settings.github.page.toast.ghCliDisabled") : t("settings.github.page.toast.ghCliEnabled"));
      },
      () => toast.error(t("settings.github.page.toast.ghCliUpdateFailed")),
    );

  const switchToAccount = (accountId: string) =>
    withBusy(
      async (control, isCurrentRuntime) => {
        const nextStatus = await control.authActivate(GITHUB_SOURCE_CONTROL_IDENTITY, accountId);
        if (isCurrentRuntime()) props.setStatus?.(GITHUB_SOURCE_CONTROL_IDENTITY, nextStatus);
      },
      () => toast.error(t("settings.github.page.toast.switchFailed")),
    );

  const removeAccount = (accountId: string) => {
    stopFlow();
    return withBusy(
      async (control, isCurrentRuntime) => {
        await control.authDisconnect(GITHUB_SOURCE_CONTROL_IDENTITY, accountId);
        if (!isCurrentRuntime()) return;
        await refreshStatus({ force: true });
        if (!isCurrentRuntime()) return;
        await props.refreshInstances?.(control, { force: true });
        if (!isCurrentRuntime()) return;
        toast.success(t("settings.github.page.toast.disconnected"));
      },
      () => toast.error(t("settings.github.page.toast.disconnectFailed")),
    );
  };

  return () => {
    if (isLoading() && !hasChecked()) {
      return (
        <Text testID={id} class={META}>
          {t("settings.sourceControl.status.checking")}
        </Text>
      );
    }
    const status = entry()?.status ?? null;
    const accounts = status?.accounts ?? [];
    const ghCli = status?.cli ?? null;
    const refreshError =
      status?.status === "unreachable" || status?.status === "temporarily-unavailable" ? status.message || t("sessionAuth.error.networkRetry") : null;
    const showCliFallback = Boolean(ghCli?.available && !ghCli.active && (!ghCli.user || ghCli.disabled));
    const busy = isBusy();
    const current = flow();

    return (
      <View testID={id} class="flex-col gap-3">
        {refreshError ? (
          <SettingsFieldRow testID={part(id, "refresh-error")} label={t("sessionAuth.error.networkTitle")} description={refreshError}>
            <Button
              testID={part(id, "retry")}
              size="sm"
              variant="outline"
              disabled={busy || isLoading() || !sourceControl}
              onPress={() => void refreshStatus({ force: true })}
              label={t("sessionAuth.error.retry")}
            />
          </SettingsFieldRow>
        ) : null}
        {accounts.length === 0 ? (
          refreshError ? null : (
            <Text testID={part(id, "not-connected")} class={META}>
              {t("settings.github.page.status.notConnected")}
            </Text>
          )
        ) : (
          <SourceControlAccountList
            accounts={accounts}
            avatarAlt={(username: string) => t("settings.github.page.avatarAlt.withLogin", { login: username })}
            currentLabel={t("settings.sourceControl.accounts.inUse")}
            sourceLabel={(account: (typeof accounts)[number]) =>
              account.source === "cli" ? t("settings.sourceControl.accountSource.cli") : t("settings.sourceControl.accountSource.oauth")}
            statusLabel={(account: (typeof accounts)[number]) => (account.status === "valid" ? null : t("settings.sourceControl.accounts.needsAuthentication"))}
            renderActions={(account: (typeof accounts)[number]) => (
              <>
                {account.status === "invalid" ? (
                  <Button
                    testID={part(id, `reauthenticate-${account.id}`)}
                    size="sm"
                    variant="outline"
                    onPress={() => void startConnect()}
                    disabled={busy}
                    label={t("settings.sourceControl.actions.reauthenticate")}
                  />
                ) : null}
                {account.source === "cli" && !account.current ? (
                  <Button
                    testID={part(id, `use-${account.id}`)}
                    size="sm"
                    variant="outline"
                    onPress={() => void switchToAccount(account.id)}
                    disabled={busy}
                    label={t("settings.sourceControl.actions.use")}
                  />
                ) : null}
                <Button
                  testID={part(id, `remove-${account.id}`)}
                  size="sm"
                  variant="ghost"
                  onPress={() => void (account.source === "cli" ? toggleGhCli(true) : removeAccount(account.id))}
                  disabled={busy}
                  label={account.source === "cli" ? t("settings.github.page.ghCli.actions.disable") : t("settings.sourceControl.actions.remove")}
                />
              </>
            )}
          />
        )}
        {current ? (
          <DeviceFlowCode
            code={current.userCode}
            description={t("settings.github.page.flow.description")}
            openLabel={t("settings.github.page.actions.openGithub")}
            onOpen={() => void openExternal(current.verificationUriComplete || current.verificationUri)}
            onCancel={stopFlow}
            disabled={busy}
          />
        ) : (
          <View class="flex-row flex-wrap items-center gap-2">
            <Button
              testID={part(id, "connect")}
              size="sm"
              variant={accounts.length > 0 ? "outline" : "default"}
              onPress={() => void startConnect()}
              disabled={busy}
              label={accounts.length > 0 ? t("settings.github.page.actions.addAccount") : t("settings.github.page.actions.connect")}
            />
          </View>
        )}
        {showCliFallback && ghCli ? (
          <SettingsFieldRow
            testID={part(id, "gh-cli")}
            label={t("settings.github.page.ghCli.title")}
            description={ghCli.disabled ? t("settings.github.page.ghCli.disabledDescription") : t("settings.github.page.ghCli.availableDescription")}
            class="border-t border-surface-subtle pt-3"
          >
            <Button
              testID={part(id, "gh-cli-toggle")}
              size="sm"
              variant="outline"
              onPress={() => void toggleGhCli(!ghCli.disabled)}
              disabled={busy}
              label={ghCli.disabled ? t("settings.github.page.ghCli.actions.enable") : t("settings.github.page.ghCli.actions.disable")}
            />
          </SettingsFieldRow>
        ) : null}
      </View>
    );
  };
}

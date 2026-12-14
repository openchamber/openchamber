import { cleanup, Clipboard, Image, openUrl, signal, Text, View } from "nsh";
import type { PublicTracker } from "@openchamber/sdk";

import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { TrackerAPI, TrackerAuthStatus, TrackerConnectResult, TrackerConnectTokenInput, TrackerDescriptor } from "@/lib/api/types";
import { resolveGuestIconName } from "@/lib/guests/icon";
import type { InstalledGuest } from "@/lib/guests/types";
import { reportSettingsSaveState } from "@/lib/persistence";
import { trackerPresentation } from "@/lib/trackers/presentation";

import { t, translate } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { cx } from "./class-names";
import { GuestIcon } from "./guest-rail-icon";
import { icons } from "./icons";
import { Input } from "./input/input";
import { IntegrationCatalogCard } from "./integration-catalog-card";
import { SettingsChipGroup, SettingsStackedField } from "./settings-section";
import { toast } from "./toast";
import { TrackerProjectMapping } from "./tracker-project-mapping";
import { TrackerSessionComments } from "./tracker-session-comments";

const AUTHORIZATION_WATCH_MS = 3 * 60_000;
const AUTHORIZATION_POLL_MS = 1_500;
const COPIED_MS = 1_500;

type AuthStatus = TrackerAuthStatus & { error?: string };

export type TrackerAuthAccess = {
  entry: { status: AuthStatus | null; isLoading: boolean; hasChecked: boolean };
  current: () => AuthStatus | null;
  refreshStatus: (trackers: TrackerAPI | undefined, provider: string, options?: { force?: boolean }) => Promise<AuthStatus | null>;
  setStatus: (provider: string, status: AuthStatus | null) => void;
};

type AccountSnapshot = { connected: boolean; ids: string; currentId: string; signInTimes: string };

function snapshotAccounts(status: TrackerAuthStatus | null): AccountSnapshot {
  const accounts = status?.accounts ?? [];
  const current = accounts.find((entry) => entry.current);
  return {
    connected: Boolean(status?.connected),
    ids: accounts.map((entry) => entry.id).slice().sort().join(","),
    currentId: current?.id || (status?.connected ? status.account?.id : "") || "",
    signInTimes: accounts.map((entry) => `${entry.id}:${entry.authorizedAt ?? 0}`).sort().join(","),
  };
}

function authorizationCompleted(previous: AccountSnapshot, next: AccountSnapshot): boolean {
  if (!next.connected) return false;
  if (!previous.connected) return true;
  return next.ids !== previous.ids || next.currentId !== previous.currentId || next.signInTimes !== previous.signInTimes;
}

const typedOrigin = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
};

const iconSources = new Map(Object.entries(icons));
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const SMALL = "text-[12px] leading-[16px]";
const NAME = "text-[14px] leading-[20px] font-medium text-foreground";
const FIELD = "h-8 min-w-0 flex-1 rounded-md px-3";

export type TrackerSettingsExtension = { guest: InstalledGuest; tracker: PublicTracker };

export type TrackerSettingsProps = {
  descriptor: TrackerDescriptor;
  extension?: TrackerSettingsExtension;
  trackerAuth?: TrackerAuthAccess;
  extensionIconSrc?: string;
  trackers?: TrackerAPI;
  isDesktopShell?: boolean;
  onFocusWindow?: () => void;
  testID?: string;
};

const NO_AUTH: TrackerAuthAccess = {
  entry: { status: null, isLoading: false, hasChecked: false },
  current: () => null,
  refreshStatus: async () => null,
  setStatus: () => undefined,
};

function TrackerGlyph(props: { name: string; class: string }) {
  return <Image src={iconSources.get(props.name)} accessibilityElementsHidden class={cx("tint-current", props.class)} />;
}

export function TrackerSettings(props: TrackerSettingsProps) {
  const trackers = props.trackers ?? getRegisteredRuntimeAPIs()?.trackers;
  const auth = () => props.trackerAuth ?? NO_AUTH;
  const providerId = () => props.descriptor.id;
  const provider = () => props.descriptor.name;
  const copy = () => trackerSettingsCopy(providerId());
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const isBusy = signal(false);
  const isWaiting = signal(false);
  const open = signal(false);
  const instance = signal("");
  const username = signal("");
  const token = signal("");
  const clientId = signal("");
  const clientSecret = signal("");
  const copied = signal(false);
  const method = signal<"oauth" | "token">(props.descriptor.authMethods.includes("oauth") ? "oauth" : "token");
  const adding = signal(false);
  const reconnectFor = signal<string | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt: string | null = null;

  const stopWaiting = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    isWaiting.set(false);
  };
  cleanup(() => {
    stopWaiting();
    if (copiedTimer !== null) clearTimeout(copiedTimer);
  });

  const cancelSignIn = () => {
    stopWaiting();
    adding.set(false);
    reconnectFor.set(null);
    const current = attempt;
    attempt = null;
    if (current && trackers) void trackers.authCancel(providerId(), current).catch(() => undefined);
  };

  const signsInThroughService = Boolean(props.extension?.tracker.login);
  if (trackers && (signsInThroughService || !auth().entry.hasChecked)) {
    void auth().refreshStatus(trackers, providerId(), signsInThroughService ? { force: true } : undefined);
  }

  const failureText = (result: Extract<TrackerConnectResult, { ok: false }>): string => {
    const name = provider();
    switch (result.code) {
      case "TOKEN_REQUIRED": return t("settings.integrations.tracker.toast.tokenRequired");
      case "TOKEN_REFUSED": return t("settings.integrations.tracker.toast.tokenRefused", { provider: name });
      case "USERNAME_REQUIRED": return t("settings.integrations.tracker.toast.usernameRequired");
      case "USERNAME_INVALID": return t("settings.integrations.tracker.toast.usernameInvalid", { provider: name });
      case "INSTANCE_REQUIRED": return t("settings.integrations.tracker.toast.instanceRequired");
      case "INSTANCE_INVALID": return t("settings.integrations.tracker.toast.instanceInvalid");
      case "INSTANCE_MISMATCH": return t("settings.integrations.tracker.toast.instanceMismatch");
      case "UNSUPPORTED_INSTANCE": return result.message || t("settings.integrations.tracker.toast.unsupportedInstance", { provider: name });
      case "CLIENT_MISSING": return t("settings.integrations.tracker.toast.clientRequired");
      case "TRACKER_UNAVAILABLE": return t("settings.integrations.tracker.toast.unavailable", { provider: name });
      case "CONNECT_SUPERSEDED": return t("settings.integrations.tracker.toast.superseded");
      case "ACCOUNT_MISMATCH": return t("settings.integrations.tracker.toast.accountMismatch", { provider: name });
      default: return result.message || t("settings.integrations.tracker.toast.connectFailed", { provider: name });
    }
  };

  const derived = () => {
    const { descriptor, extension } = props;
    const status = auth().entry.status;
    const connect = status?.connect;
    const takesToken = Boolean(extension) && descriptor.authMethods.includes("token");
    const takesOauth = descriptor.authMethods.includes("oauth");
    const bothMethods = takesOauth && takesToken;
    const formMethod: "oauth" | "token" = !takesToken ? "oauth" : !takesOauth ? "token" : method();
    const savedClientSite = connect?.clients?.[0] ?? null;
    const reconnectId = reconnectFor();
    const reconnectSite = reconnectId !== null ? (status?.accounts ?? []).find((entry) => entry.id === reconnectId)?.instance ?? null : null;
    const needsInstance = Boolean(extension) && connect?.instances.kind === "user" && reconnectId === null
      && (!connect.instance
        || (formMethod === "oauth" && !status?.connected && savedClientSite !== null)
        || (descriptor.capabilities.multipleAccounts && adding() && formMethod !== "oauth"));
    const instanceOrigin = reconnectSite ?? (needsInstance ? typedOrigin(instance()) : connect?.instance ?? null);
    const needsClient = formMethod === "oauth" && (reconnectSite
      ? savedClientSite !== reconnectSite
      : !connect?.hasClient || (needsInstance && instanceOrigin !== null && instanceOrigin !== savedClientSite));
    const tokenFormat = extension?.tracker.token;
    const needsUsername = takesToken && tokenFormat?.username === true;
    const createTokenUrl = tokenFormat?.createPath && instanceOrigin ? `${instanceOrigin}${tokenFormat.createPath}` : null;
    const instanceInput = needsInstance ? instance().trim() || undefined : undefined;
    return {
      status, connect, takesToken, takesOauth, bothMethods, formMethod, reconnectSite, needsInstance,
      needsClient, tokenFormat, needsUsername, createTokenUrl, instanceInput,
    };
  };

  const startConnect = async () => {
    if (!trackers) return;
    const d = derived();
    const name = provider();
    stopWaiting();
    isBusy.set(true);
    const previous = snapshotAccounts(auth().current());
    try {
      if (props.extension) {
        if (d.needsInstance && !instance().trim()) {
          toast.error(t("settings.integrations.tracker.toast.instanceRequired"));
          return;
        }
        const nextClientId = clientId().trim();
        if (nextClientId || d.needsClient) {
          if (!nextClientId) {
            toast.error(t("settings.integrations.tracker.toast.clientRequired"));
            return;
          }
          reportSettingsSaveState("saving");
          const saved = await trackers.authSaveOAuthClient(providerId(), {
            instance: d.instanceInput ?? d.reconnectSite ?? undefined,
            clientId: nextClientId,
            clientSecret: clientSecret().trim() || undefined,
          });
          if (!saved.ok) {
            reportSettingsSaveState("error");
            toast.error(failureText(saved));
            return;
          }
          reportSettingsSaveState("saved");
          clientSecret.set("");
        }
      }
      const payload = await trackers.authStart(providerId(), props.isDesktopShell ? "desktop" : "web", {
        instance: d.instanceInput,
        accountId: reconnectFor() ?? undefined,
      });
      attempt = payload.attempt ?? null;
      isWaiting.set(true);
      open.set(true);
      void openUrl(payload.authorizationUrl);
      const deadline = Date.now() + AUTHORIZATION_WATCH_MS;
      pollTimer = setInterval(() => {
        void (async () => {
          if (Date.now() > deadline) {
            stopWaiting();
            toast.error(translate(copy().toastAuthorizationFailed, { provider: name }));
            return;
          }
          const next = await auth().refreshStatus(trackers, providerId(), { force: true });
          if (authorizationCompleted(previous, snapshotAccounts(next))) {
            stopWaiting();
            attempt = null;
            clientId.set("");
            adding.set(false);
            reconnectFor.set(null);
            toast.success(translate(copy().toastConnected, { provider: name }));
            props.onFocusWindow?.();
          }
        })();
      }, AUTHORIZATION_POLL_MS);
    } catch (error) {
      toast.error(
        translate(copy().toastStartConnectFailed, { provider: name }),
        props.extension && error instanceof Error && error.message ? { description: error.message } : undefined,
      );
      stopWaiting();
    } finally {
      isBusy.set(false);
    }
  };

  const connectToken = async () => {
    if (!trackers) return;
    const d = derived();
    const nextToken = token().trim();
    if (!nextToken) {
      toast.error(t("settings.integrations.tracker.toast.tokenRequired"));
      return;
    }
    if (d.needsUsername && !username().trim()) {
      toast.error(t("settings.integrations.tracker.toast.usernameRequired"));
      return;
    }
    if (d.needsInstance && !instance().trim()) {
      toast.error(t("settings.integrations.tracker.toast.instanceRequired"));
      return;
    }
    isBusy.set(true);
    reportSettingsSaveState("saving");
    try {
      const input: TrackerConnectTokenInput = { token: nextToken };
      if (d.needsUsername) input.username = username().trim();
      if (d.needsInstance) input.instance = instance().trim();
      const target = reconnectFor();
      if (target) input.accountId = target;
      const result = await trackers.authConnectToken(providerId(), input);
      if (!result.ok) {
        reportSettingsSaveState("error");
        toast.error(failureText(result));
        return;
      }
      token.set("");
      username.set("");
      adding.set(false);
      reconnectFor.set(null);
      reportSettingsSaveState("saved");
      await auth().refreshStatus(trackers, providerId(), { force: true });
      toast.success(translate(copy().toastConnected, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const activateAccount = async (accountId: string) => {
    if (!trackers || !accountId) return;
    isBusy.set(true);
    try {
      auth().setStatus(providerId(), await trackers.authActivate(providerId(), accountId));
      toast.success(translate(copy().toastAccountSwitched, { provider: provider() }));
    } catch {
      toast.error(translate(copy().toastAccountSwitchFailed, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const disconnect = async () => {
    if (!trackers) return;
    isBusy.set(true);
    try {
      stopWaiting();
      await trackers.authDisconnect(providerId());
      reconnectFor.set(null);
      toast.success(translate(copy().toastDisconnected, { provider: provider() }));
      await auth().refreshStatus(trackers, providerId(), { force: true });
    } catch {
      toast.error(translate(copy().toastDisconnectFailed, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const copyRedirect = async () => {
    const uri = derived().connect?.redirectUri ?? "";
    if (!uri) return;
    const written = await Clipboard.writeText(uri);
    if (written === "failed") return;
    copied.set(true);
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => copied.set(false), COPIED_MS);
  };

  return () => {
    if (!trackers) return null;
    const { descriptor, extension } = props;
    const { capabilities } = descriptor;
    const d = derived();
    const status = d.status;
    const { isLoading, hasChecked } = auth().entry;
    const name = provider();
    const c = copy();
    const icon = trackerPresentation(providerId()).icon;
    const canConnect = d.takesOauth || d.takesToken;
    const connected = Boolean(status?.connected);
    const account = status?.connected ? status.account ?? null : null;
    const user = account?.user;
    const storedAccounts = status?.accounts ?? [];
    const removable = (connected && account?.method !== "service") || storedAccounts.some((entry) => entry.method !== "service");
    const serviceLogin = extension?.tracker.login ?? null;
    const serviceNote = !serviceLogin || connected
      ? null
      : status?.error
        ? <Text testID={part("service-error")} class={cx(META, "text-status-error")} style={{ writingDirection: "auto" }}>{status.error}</Text>
        : hasChecked && storedAccounts.length === 0
          ? <Text testID={part("service-hint")} class={cx(META, "text-muted-foreground")}>{serviceLogin.hint}</Text>
          : null;
    const writtenOff = !connected ? storedAccounts.find((entry) => entry.status === "invalid" || entry.health) ?? null : null;
    const attentionHealth = account?.health ?? writtenOff?.health ?? null;
    const invalidAccount = account?.status === "invalid" || (!connected && storedAccounts.some((entry) => entry.status === "invalid"));
    const needsAttention = invalidAccount || Boolean(attentionHealth);
    const otherAccounts = capabilities.multipleAccounts && status?.connected ? (status.accounts ?? []).filter((entry) => !entry.current) : [];
    const displayName = user?.name?.trim() || translate(c.unknownUser);
    const workspaceName = account?.name?.trim() && account.name.trim() !== displayName ? account.name.trim() : null;
    const statusLabel = isWaiting()
      ? translate(c.waiting)
      : isLoading && !hasChecked
        ? t("common.loading")
        : needsAttention
          ? t("settings.integrations.tracker.status.invalid")
          : connected
            ? account?.name?.trim() || translate(c.connected)
            : translate(c.notConnected);
    const settingsItem = `integrations.${providerId()}`;
    const showForms = Boolean(extension) && (!connected || (capabilities.multipleAccounts && adding()) || reconnectFor() !== null);
    const busy = isBusy();
    const waiting = isWaiting();
    const connect = d.connect;

    const connectForms = showForms ? (
      <View testID={part("forms")} class="gap-3">
        {d.bothMethods ? (
          <SettingsChipGroup
            accessibilityLabel={t("settings.integrations.tracker.method.label")}
            value={d.formMethod}
            onChange={(value: "oauth" | "token") => method.set(value)}
            options={[
              { value: "oauth", label: t("settings.integrations.tracker.method.oauth") },
              { value: "token", label: t("settings.integrations.tracker.method.token") },
            ]}
          />
        ) : null}
        {d.needsInstance && connect?.instances.kind === "user" ? (
          <SettingsStackedField label={connect.instances.label} controlClass="w-full max-w-none">
            <Input
              testID={part("instance")}
              value={instance()}
              onChange={(value) => instance.set(value)}
              placeholder={connect.instances.placeholder ?? "https://"}
              label={connect.instances.label}
              class={FIELD}
              disabled={busy || waiting}
            />
          </SettingsStackedField>
        ) : null}
        {d.formMethod === "oauth" && d.needsClient ? (
          <>
            <SettingsStackedField label={t("settings.integrations.tracker.field.clientId")} controlClass="w-full max-w-none">
              <Input testID={part("client-id")} value={clientId()} onChange={(value) => clientId.set(value)} label={t("settings.integrations.tracker.field.clientId")} class={FIELD} disabled={busy || waiting} />
            </SettingsStackedField>
            <SettingsStackedField label={t("settings.integrations.tracker.field.clientSecret")} controlClass="w-full max-w-none">
              <Input testID={part("client-secret")} value={clientSecret()} onChange={(value) => clientSecret.set(value)} label={t("settings.integrations.tracker.field.clientSecret")} class={FIELD} disabled={busy || waiting} />
            </SettingsStackedField>
            {connect?.redirectUri ? (
              <SettingsStackedField
                label={t("settings.integrations.tracker.field.redirectUri")}
                info={t("settings.integrations.tracker.field.redirectUri.info", { provider: name })}
                controlClass="w-full max-w-none"
              >
                <Input testID={part("redirect")} value={connect.redirectUri} label={t("settings.integrations.tracker.field.redirectUri")} disabled class={FIELD} />
                <Button
                  testID={part("copy-redirect")}
                  size="sm"
                  variant="outline"
                  onPress={() => void copyRedirect()}
                  label={copied() ? t("settings.integrations.tracker.actions.copied") : t("settings.integrations.tracker.actions.copyRedirect")}
                />
              </SettingsStackedField>
            ) : null}
          </>
        ) : null}
        {d.formMethod === "token" ? (
          <>
            {d.needsUsername ? (
              <SettingsStackedField label={t("settings.integrations.tracker.field.username")} controlClass="w-full max-w-none">
                <Input testID={part("username")} value={username()} onChange={(value) => username.set(value)} label={t("settings.integrations.tracker.field.username")} class={FIELD} disabled={busy} />
              </SettingsStackedField>
            ) : null}
            <SettingsStackedField
              label={t("settings.integrations.tracker.field.token")}
              info={t("settings.integrations.tracker.field.token.info", { provider: name })}
              controlClass="w-full max-w-none"
            >
              <Input testID={part("token")} value={token()} onChange={(value) => token.set(value)} label={t("settings.integrations.tracker.field.token")} class={FIELD} disabled={busy} />
            </SettingsStackedField>
            {d.createTokenUrl || (d.tokenFormat?.scopes.length ?? 0) > 0 ? (
              <View class={cx(META, "flex-col items-start gap-0.5 text-muted-foreground")}>
                {d.createTokenUrl ? (
                  <Button
                    testID={part("create-token")}
                    size="xs"
                    variant="link"
                    class="h-auto p-0"
                    onPress={() => { if (d.createTokenUrl) void openUrl(d.createTokenUrl); }}
                    label={t("settings.sourceControl.token.create")}
                  />
                ) : null}
                {d.tokenFormat && d.tokenFormat.scopes.length > 0 ? (
                  <Text>
                    {`${t("settings.integrations.tracker.field.token.scopes")} `}
                    <Text class="font-mono text-foreground">{d.tokenFormat.scopes.join(", ")}</Text>
                  </Text>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    ) : null;

    const addAccount = () => {
      const picksSite = capabilities.multipleAccounts && connect?.instances.kind === "user";
      if (!extension || (!picksSite && d.formMethod === "oauth" && !d.bothMethods && connect?.hasClient && !d.needsInstance)) {
        void startConnect();
        return;
      }
      instance.set(connect?.instance ?? "");
      adding.set(true);
    };

    const reconnect = (accountId?: string) => {
      if (!extension) {
        void startConnect();
        return;
      }
      const target = accountId ?? account?.id ?? writtenOff?.id ?? "";
      const stored = storedAccounts.find((entry) => entry.id === target);
      reconnectFor.set(target);
      adding.set(false);
      if (d.bothMethods) method.set(stored?.method === "token" ? "token" : "oauth");
      else if (d.takesToken) method.set("token");
      if (d.needsUsername) username.set(stored?.login ?? "");
    };

    const connectLabel = translate(c.connect, { provider: name });
    const connectButtons = (
      <View testID={part("buttons")} class="flex-row flex-wrap items-center gap-2">
        {showForms ? (
          <Button
            testID={part("connect")}
            size="sm"
            variant="default"
            onPress={() => void (d.formMethod === "token" ? connectToken() : startConnect())}
            disabled={busy || waiting || (isLoading && !hasChecked)}
          >
            {busy ? <TrackerGlyph name="loader-4" class="size-3.5 animate-spin" /> : null}
            <Text>{connectLabel}</Text>
          </Button>
        ) : null}
        {!extension && d.takesOauth && !connected ? (
          <Button testID={part("connect")} size="sm" variant="default" onPress={() => void startConnect()} disabled={busy || waiting || (isLoading && !hasChecked)}>
            {busy ? <TrackerGlyph name="loader-4" class="size-3.5 animate-spin" /> : null}
            <Text>{connectLabel}</Text>
          </Button>
        ) : null}
        {connected && capabilities.multipleAccounts && canConnect && !showForms ? (
          <Button testID={part("add-account")} size="sm" variant="outline" onPress={addAccount} disabled={busy || waiting} label={translate(c.addAccount, { provider: name })} />
        ) : null}
        {connected && showForms ? (
          <Button testID={part("cancel")} size="sm" variant="ghost" onPress={cancelSignIn} disabled={busy} label={t("settings.common.actions.cancel")} />
        ) : null}
        {removable ? (
          <Button testID={part("disconnect")} size="sm" variant="destructive" onPress={() => void disconnect()} disabled={busy} label={translate(c.disconnect)} />
        ) : null}
      </View>
    );

    const instanceLine = (value: string, testID?: string) => (
      <Text testID={testID} class={cx(SMALL, "mt-0.5 truncate text-muted-foreground")}>{t("settings.integrations.tracker.account.instance", { instance: value })}</Text>
    );

    return (
      <IntegrationCatalogCard
        testID={props.testID}
        settingsItem={settingsItem}
        logo={extension ? (
          <GuestIcon icon={resolveGuestIconName(extension.guest.icon)} iconSrc={props.extensionIconSrc} class="size-5 text-foreground" />
        ) : (
          <TrackerGlyph name={icon} class="size-5 text-foreground" />
        )}
        name={name}
        description={extension
          ? t("settings.integrations.tracker.extension.description", { name: extension.guest.name })
          : translate(c.description, { provider: name })}
        status={statusLabel}
        statusTone={waiting ? "warning" : needsAttention ? "warning" : connected ? "success" : "neutral"}
        open={waiting || open()}
        onOpenChange={(next: boolean) => open.set(isWaiting() || next)}
      >
        <View class="gap-3">
          {connected ? (
            <View testID={part("account")} class="min-w-0 flex-row items-center gap-3">
              {user?.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  accessibilityLabel={translate(c.avatarAlt, { name: displayName, provider: name })}
                  class="size-10 shrink-0 rounded-full border border-interactive-border bg-surface-muted"
                  style={{ objectFit: "cover" }}
                />
              ) : (
                <View class="size-10 shrink-0 items-center justify-center rounded-full border border-interactive-border bg-surface-muted">
                  <TrackerGlyph name={icon} class="size-4 text-muted-foreground" />
                </View>
              )}
              <View class="min-w-0 flex-1">
                <Text class={cx(NAME, "truncate")}>{displayName}</Text>
                {workspaceName ? <Text class={cx(SMALL, "mt-0.5 truncate text-muted-foreground")}>{workspaceName}</Text> : null}
                {connect?.instance ? instanceLine(connect.instance) : null}
              </View>
            </View>
          ) : waiting ? (
            <Text class={cx(SMALL, "text-muted-foreground")}>{translate(c.flowDescription, { provider: name })}</Text>
          ) : null}
          {needsAttention ? (
            <View testID={part("attention")} class="gap-0.5">
              {writtenOff?.name ? <Text class={cx(NAME, "truncate")}>{writtenOff.name}</Text> : null}
              {!connected && connect?.instance ? instanceLine(connect.instance) : null}
              {invalidAccount ? <Text class={cx(META, "text-status-warning")}>{t("settings.integrations.tracker.invalid.hint", { provider: name })}</Text> : null}
              {attentionHealth ? (
                <>
                  <Text class={cx(META, "text-muted-foreground")}>{attentionHealth.reason}</Text>
                  {canConnect ? (
                    <View class="flex-row">
                      <Button
                        testID={part("reconnect")}
                        size="sm"
                        variant="outline"
                        onPress={() => reconnect(account?.id ?? writtenOff?.id)}
                        disabled={busy || waiting}
                        label={t("settings.integrations.tracker.actions.reconnect")}
                      />
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}

          {connected ? (
            <>
              {capabilities.projectMapping ? (
                <TrackerProjectMapping trackers={trackers} providerId={providerId()} provider={name} accountId={account?.id ?? null} />
              ) : null}
              {capabilities.sessionComments ? (
                <TrackerSessionComments trackers={trackers} providerId={providerId()} provider={name} />
              ) : null}
              {otherAccounts.length > 0 ? (
                <View class="gap-2">
                  <Text class={cx(MICRO, "text-muted-foreground")}>{translate(c.otherAccounts, { provider: name })}</Text>
                  <View class="gap-1">
                    {otherAccounts.map((entry, index) => (
                      <View testID={part(`other-${index}`)} class="flex-row items-center justify-between gap-3 rounded-md bg-tile-inset px-3 py-2">
                        <View class="min-w-0 flex-1">
                          <Text class={cx(NAME, "truncate")}>{entry.name?.trim() || translate(c.connected)}</Text>
                          {entry.status === "invalid" ? (
                            <Text class={cx(SMALL, "truncate text-status-warning")}>{t("settings.integrations.tracker.status.invalid")}</Text>
                          ) : entry.health ? (
                            <Text class={cx(SMALL, "truncate text-status-warning")}>{entry.health.reason}</Text>
                          ) : entry.user?.name && entry.user.name !== entry.name ? (
                            <Text class={cx(SMALL, "truncate text-muted-foreground")}>{entry.user.name}</Text>
                          ) : null}
                          {entry.instance ? instanceLine(entry.instance) : null}
                        </View>
                        {entry.health ? (
                          <Button
                            testID={part(`other-${index}-reconnect`)}
                            size="sm"
                            variant="outline"
                            onPress={() => reconnect(entry.id)}
                            disabled={busy || waiting}
                            label={t("settings.integrations.tracker.actions.reconnect")}
                          />
                        ) : null}
                        <Button
                          testID={part(`other-${index}-switch`)}
                          size="sm"
                          variant="ghost"
                          onPress={() => void activateAccount(entry.id)}
                          disabled={busy || entry.status === "invalid"}
                          label={translate(c.switchTo)}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
              {connectForms}
              {connectButtons}
            </>
          ) : waiting ? (
            <View testID={part("waiting")} class="flex-row flex-wrap items-center gap-2">
              <View class="flex-row items-baseline">
                <Text class={cx(MICRO, "text-muted-foreground")}>{translate(c.flowWaiting)}</Text>
                <BusyDots />
              </View>
              <Button testID={part("cancel")} size="sm" variant="ghost" disabled={busy} onPress={cancelSignIn} label={t("settings.common.actions.cancel")} />
            </View>
          ) : canConnect ? (
            <>
              {serviceNote}
              {connectForms}
              {connectButtons}
            </>
          ) : serviceLogin ? serviceNote : (
            <Text testID={part("unsupported")} class={cx(META, "text-muted-foreground")}>{translate(c.unsupportedSignIn, { provider: name })}</Text>
          )}
        </View>
      </IntegrationCatalogCard>
    );
  };
}

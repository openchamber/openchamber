import { cleanup, computed, effect, signal, Text, View } from "nsh";
import { isGuestApproved } from "@openchamber/sdk";

import { resolveGuestIconName } from "@/lib/guests/icon";
import type { GuestOauthStatus } from "@/lib/guests/oauth";
import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import type { NotificationChannel } from "@/lib/notifications/channels";
import { reportSettingsSaveState } from "@/lib/persistence";
import { extensionTrackerGuest } from "@/lib/trackers/extension";
import type { TrackerDescriptor } from "@/lib/trackers/types";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { IntegrationCatalogCard } from "./integration-catalog-card";
import { NotificationChannelCard } from "./notification-channel-card";
import type { NotificationChannelCardProps } from "./notification-channel-card";
import { SettingsSection, SettingsStackedField } from "./settings-section";
import { toast } from "./toast";
import { TrackerSettings } from "./tracker-settings";
import type { TrackerSettingsProps } from "./tracker-settings";

type GuestConnection = GuestOauthStatus["connection"];

export type GuestOauthAccess = {
  status: (guestId: string) => GuestOauthStatus | undefined;
  setStatus: (guestId: string, status: GuestOauthStatus) => void;
  refresh: (guestId: string) => Promise<GuestOauthStatus | null>;
  saveClient: (guestId: string, clientId: string, clientSecret?: string) => Promise<GuestOauthStatus | null>;
  saveToken: (guestId: string, token: string, username?: string) => Promise<GuestOauthStatus | null>;
  saveSettings: (guestId: string, settings: Record<string, string>) => Promise<GuestOauthStatus | null>;
  start: (guestId: string) => Promise<string | null>;
  disconnect: (guestId: string) => Promise<GuestOauthStatus | null>;
  completed: (previous: GuestConnection, next: GuestConnection) => boolean;
  pollMs: number;
  watchMs: number;
};

export type GuestIntegrationHost = {
  runtimeKey?: () => string;
  iconSrcOf?: (guest: InstalledGuest) => string | undefined;
  isDesktopShell?: boolean;
  onFocusWindow?: () => void;
  openExternalUrl?: (url: string) => void;
  copyText?: (text: string) => Promise<{ ok: boolean }>;
};

const NO_OAUTH: GuestOauthAccess = {
  status: () => undefined,
  setStatus: () => undefined,
  refresh: async () => null,
  saveClient: async () => null,
  saveToken: async () => null,
  saveSettings: async () => null,
  start: async () => null,
  disconnect: async () => null,
  completed: () => false,
  pollMs: 1_500,
  watchMs: 3 * 60_000,
};

const NO_HOST: GuestIntegrationHost = {};

const FIELD_CONTROL = "w-full max-w-none";
const FIELD_INPUT = "h-8 min-w-0 flex-1 rounded-md";

export type GuestIntegrationCardProps = {
  guest: InstalledGuest;
  oauth?: GuestOauthAccess;
  host?: GuestIntegrationHost;
  testID?: string;
};

export function GuestIntegrationCard(props: GuestIntegrationCardProps) {
  const oauth = () => props.oauth ?? NO_OAUTH;
  const host = () => props.host ?? NO_HOST;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const open = signal(false);
  const isBusy = signal(false);
  const isWaiting = signal(false);
  const clientId = signal("");
  const clientSecret = signal("");
  const token = signal("");
  const username = signal("");
  const settings = signal<Record<string, string>>({});
  const copied = signal(false);
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  const ownerRuntimeKey = host().runtimeKey?.() ?? "";
  let mounted = true;
  const isCurrent = () => mounted && (host().runtimeKey?.() ?? "") === ownerRuntimeKey;
  const status = computed(() => oauth().status(props.guest.id));

  const stopWaiting = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    isWaiting.set(false);
  };

  void oauth().refresh(props.guest.id);
  cleanup(() => {
    mounted = false;
    stopWaiting();
    if (copiedTimer !== null) clearTimeout(copiedTimer);
  });

  effect(() => {
    const current = status();
    if (current) settings.set(current.settings);
  });

  const integration = () => props.guest.integration;
  const name = () => integration()?.name ?? "";
  const needsUsername = () => integration()?.auth === "token" && integration()?.token?.scheme === "basic";
  const connected = () => Boolean(status()?.connection.connected);

  const saveClient = async (): Promise<boolean> => {
    if (!isCurrent()) return false;
    const nextId = clientId().trim();
    if (!nextId) {
      if (status()?.hasClient) return true;
      toast.error(t("settings.integrations.guests.toast.clientRequired"));
      return false;
    }
    reportSettingsSaveState("saving");
    const saved = await oauth().saveClient(props.guest.id, nextId, clientSecret().trim() || undefined);
    if (!isCurrent()) return false;
    if (!saved) {
      reportSettingsSaveState("error");
      toast.error(t("settings.integrations.guests.toast.saveFailed", { name: name() }));
      return false;
    }
    oauth().setStatus(props.guest.id, saved);
    clientSecret.set("");
    reportSettingsSaveState("saved");
    return true;
  };

  const saveDeclaredSettings = async (next: Record<string, string> = settings()): Promise<boolean> => {
    if (!isCurrent()) return false;
    const stored = status()?.settings ?? {};
    const declared = integration()?.settings ?? [];
    const unchanged = declared.every((field) => (next[field.id] ?? "").trim() === (stored[field.id] ?? ""));
    if (unchanged) return true;
    reportSettingsSaveState("saving");
    const saved = await oauth().saveSettings(props.guest.id, next);
    if (!isCurrent()) return false;
    if (!saved) {
      reportSettingsSaveState("error");
      toast.error(t("settings.integrations.guests.toast.saveFailed", { name: name() }));
      return false;
    }
    oauth().setStatus(props.guest.id, saved);
    reportSettingsSaveState("saved");
    return true;
  };

  const saveToken = async (): Promise<boolean> => {
    if (!isCurrent()) return false;
    const nextToken = token().trim();
    if (!nextToken) {
      if (connected()) return true;
      toast.error(t("settings.integrations.guests.toast.tokenRequired"));
      return false;
    }
    const nextUsername = username().trim();
    if (needsUsername() && !nextUsername) {
      toast.error(t("settings.integrations.guests.toast.usernameRequired"));
      return false;
    }
    reportSettingsSaveState("saving");
    const saved = await oauth().saveToken(props.guest.id, nextToken, needsUsername() ? nextUsername : undefined);
    if (!isCurrent()) return false;
    if (!saved) {
      reportSettingsSaveState("error");
      toast.error(t("settings.integrations.guests.toast.tokenInvalid"));
      return false;
    }
    oauth().setStatus(props.guest.id, saved);
    token.set("");
    username.set("");
    reportSettingsSaveState("saved");
    return true;
  };

  const startConnect = async (): Promise<void> => {
    if (!isCurrent()) return;
    stopWaiting();
    isBusy.set(true);
    const auth = integration()?.auth;
    const previous = status()?.connection ?? { connected: false, account: "" };
    try {
      if (auth === "token") {
        const saved = await saveToken();
        if (saved) {
          if ((integration()?.settings ?? []).length > 0) {
            if (!await saveDeclaredSettings()) return;
          }
          if (!isCurrent()) return;
          toast.success(t("settings.integrations.guests.toast.connected", { name: name() }));
        }
        return;
      }
      if (auth === "oauth" && !status()?.hasClient) {
        if (!await saveClient()) return;
      }
      const authorizationUrl = await oauth().start(props.guest.id);
      if (!isCurrent()) return;
      if (!authorizationUrl) {
        toast.error(t("settings.integrations.guests.toast.startFailed", { name: name() }));
        return;
      }
      isWaiting.set(true);
      open.set(true);
      host().openExternalUrl?.(authorizationUrl);
      const deadline = Date.now() + oauth().watchMs;
      pollTimer = setInterval(() => {
        void (async () => {
          if (!isCurrent()) {
            stopWaiting();
            return;
          }
          if (Date.now() > deadline) {
            stopWaiting();
            toast.error(t("settings.integrations.guests.toast.authorizationFailed", { name: name() }));
            return;
          }
          const next = await oauth().refresh(props.guest.id);
          if (!isCurrent()) return;
          if (next && oauth().completed(previous, next.connection)) {
            stopWaiting();
            toast.success(t("settings.integrations.guests.toast.connected", { name: name() }));
            if (host().isDesktopShell) host().onFocusWindow?.();
          }
        })();
      }, oauth().pollMs);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to start guest connect:", error);
      toast.error(t("settings.integrations.guests.toast.startFailed", { name: name() }));
      stopWaiting();
    } finally {
      if (isCurrent()) isBusy.set(false);
    }
  };

  const disconnect = async (): Promise<void> => {
    if (!isCurrent()) return;
    isBusy.set(true);
    try {
      stopWaiting();
      const next = await oauth().disconnect(props.guest.id);
      if (!isCurrent()) return;
      if (!next) {
        toast.error(t("settings.integrations.guests.toast.disconnectFailed", { name: name() }));
        return;
      }
      oauth().setStatus(props.guest.id, next);
      toast.success(t("settings.integrations.guests.toast.disconnected", { name: name() }));
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to disconnect guest:", error);
      toast.error(t("settings.integrations.guests.toast.disconnectFailed", { name: name() }));
    } finally {
      if (isCurrent()) isBusy.set(false);
    }
  };

  const copyRedirect = async (): Promise<void> => {
    const uri = status()?.redirectUri ?? "";
    if (!uri || !host().copyText) return;
    const result = await host().copyText?.(uri);
    if (!result?.ok) return;
    copied.set(true);
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => copied.set(false), 1500);
  };

  const auth = () => integration()?.auth;
  const usernameLabel = () => integration()?.token?.usernameLabel ?? t("settings.integrations.guests.field.username");
  const redirectUri = () => status()?.redirectUri ?? "";
  const statusLabel = () => {
    if (isWaiting()) return t("settings.integrations.guests.status.waiting");
    if (!connected()) return t("settings.integrations.guests.status.notConnected");
    return status()?.connection.account.trim() || t("settings.integrations.guests.status.connected");
  };

  return (
    <If when={integration()}>
      <IntegrationCatalogCard
        testID={props.testID}
        logo={<GuestIcon icon={resolveGuestIconName(props.guest.icon)} iconSrc={host().iconSrcOf?.(props.guest)} class="size-5 text-foreground" />}
        name={name()}
        description={integration()?.description ?? ""}
        status={statusLabel()}
        statusTone={isWaiting() ? "warning" : connected() ? "success" : "neutral"}
        open={isWaiting() || open()}
        onOpenChange={(nextOpen: boolean) => open.set(isWaiting() ? true : nextOpen)}
      >
        <View testID={part("fields")} class="flex-col gap-3">
          <If when={auth() === "oauth"}>
            <View class="flex-col gap-3">
              <SettingsStackedField label={t("settings.integrations.guests.field.clientId")} controlClass={FIELD_CONTROL}>
                <Input testID={part("client-id")} label={t("settings.integrations.guests.field.clientId")} value={clientId()} onChange={clientId.set} class={FIELD_INPUT} disabled={isBusy()} />
              </SettingsStackedField>
              <SettingsStackedField label={t("settings.integrations.guests.field.clientSecret")} controlClass={FIELD_CONTROL}>
                <Input testID={part("client-secret")} label={t("settings.integrations.guests.field.clientSecret")} masked value={clientSecret()} onChange={clientSecret.set} class={FIELD_INPUT} disabled={isBusy()} />
              </SettingsStackedField>
            </View>
          </If>
          <If when={needsUsername()}>
            <SettingsStackedField label={usernameLabel()} controlClass={FIELD_CONTROL}>
              <Input testID={part("username")} label={usernameLabel()} value={username()} onChange={username.set} class={FIELD_INPUT} disabled={isBusy()} />
            </SettingsStackedField>
          </If>
          <If when={auth() === "token"}>
            <SettingsStackedField label={t("settings.integrations.guests.field.token")} info={t("settings.integrations.guests.field.token.info")} controlClass={FIELD_CONTROL}>
              <Input testID={part("token")} label={t("settings.integrations.guests.field.token")} masked value={token()} onChange={token.set} class={FIELD_INPUT} disabled={isBusy()} />
            </SettingsStackedField>
          </If>
          <Each of={integration()?.settings ?? []} key={(field) => field.id}>{(field) => (
            <SettingsStackedField label={field().label} controlClass={FIELD_CONTROL}>
              <Input
                testID={part(`setting-${field().id}`)}
                label={field().label}
                masked={field().secret === true}
                placeholder={field().secret && status()?.secretsSet.includes(field().id) ? t("settings.integrations.guest.secret.saved") : undefined}
                value={settings()[field().id] ?? ""}
                onChange={(value: string) => settings.set({ ...settings(), [field().id]: value })}
                onBlur={() => void saveDeclaredSettings()}
                class={FIELD_INPUT}
                disabled={isBusy()}
              />
            </SettingsStackedField>
          )}</Each>
          <If when={auth() === "oauth"}>
            <SettingsStackedField label={t("settings.integrations.guests.field.redirectUri")} info={t("settings.integrations.guests.field.redirectUri.info")} controlClass={FIELD_CONTROL}>
              <Input testID={part("redirect")} label={t("settings.integrations.guests.field.redirectUri")} value={redirectUri()} class={FIELD_INPUT} />
              <Button testID={part("copy-redirect")} size="sm" variant="outline" disabled={!redirectUri()} onPress={() => void copyRedirect()}>
                <Text>{copied() ? t("settings.integrations.guests.actions.copied") : t("settings.integrations.guests.actions.copyRedirect")}</Text>
              </Button>
            </SettingsStackedField>
          </If>
          <View class="flex-row flex-wrap items-center gap-2">
            <If when={connected()}>
              <Button testID={part("disconnect")} size="sm" variant="destructive" disabled={isBusy()} onPress={() => void disconnect()}>
                <Text>{t("settings.integrations.guests.actions.disconnect")}</Text>
              </Button>
            </If>
            <If when={!connected()}>
              <Button testID={part("connect")} size="sm" disabled={isBusy() || isWaiting()} onPress={() => void startConnect()}>
                <If when={isBusy()}><Icon name="loader-4" class="size-3.5 animate-spin" /></If>
                <Text>{t("settings.integrations.guests.actions.connect")}</Text>
              </Button>
            </If>
          </View>
        </View>
      </IntegrationCatalogCard>
    </If>
  );
}

export type GuestIntegrationsSectionProps = {
  oauth?: GuestOauthAccess;
  host?: GuestIntegrationHost;
  isVSCodeRuntime?: boolean;
  loadGuestCatalog?: () => Promise<void>;
  loadNotificationChannels?: () => Promise<NotificationChannel[] | null>;
  trackerSettings?: (descriptor: TrackerDescriptor) => Omit<TrackerSettingsProps, "descriptor" | "extension" | "testID">;
  trackerDescriptors?: () => readonly TrackerDescriptor[];
  channelActions?: Pick<NotificationChannelCardProps, "connectNotificationChannel" | "disconnectNotificationChannel" | "authenticatedAsset">;
  testID?: string;
};

export function GuestIntegrationsSection(props: GuestIntegrationsSectionProps) {
  const guests = select(useGuestsStore, (state) => state.guests);
  const runtimeKey = select(useGuestsStore, (state) => state.runtimeKey);
  const channels = signal<NotificationChannel[]>([]);
  const ownerRuntimeKey = props.host?.runtimeKey?.() ?? "";
  let channelsLoadFailed = false;

  const refreshChannels = async () => {
    const load = props.loadNotificationChannels;
    if (!load) return;
    const loaded = await load();
    if ((props.host?.runtimeKey?.() ?? "") !== ownerRuntimeKey) return;
    if (loaded === null) {
      if (!channelsLoadFailed) toast.error(t("settings.integrations.channels.toast.loadFailed"));
      channelsLoadFailed = true;
      return;
    }
    channelsLoadFailed = false;
    channels.set(loaded);
  };

  void props.loadGuestCatalog?.();

  effect(() => {
    guests();
    if (props.isVSCodeRuntime) return;
    void refreshChannels();
  });

  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const extensionTrackers = computed(() => (props.trackerDescriptors?.() ?? []).flatMap((descriptor) => {
    const guest = extensionTrackerGuest(descriptor, guests());
    return guest?.tracker ? [{ descriptor, extension: { guest, tracker: guest.tracker } }] : [];
  }));
  const cards = computed(() => guests().filter((guest) =>
    guest.source !== "bundled" && guest.integration && guest.enabled !== false && isGuestApproved(guest.capabilities)));

  return (
    <If when={!props.isVSCodeRuntime && (cards().length > 0 || channels().length > 0 || extensionTrackers().length > 0)}>
      <SettingsSection
        testID={props.testID}
        title={t("settings.integrations.guests.title")}
        info={t("settings.integrations.guests.info")}
        settingsItem="integrations.guests"
        contentClass="gap-3"
      >
        <Each of={cards()} key={(guest) => `${runtimeKey()}:${guest.id}`}>{(guest) => (
          <GuestIntegrationCard testID={part(guest().id)} guest={guest()} oauth={props.oauth} host={props.host} />
        )}</Each>
        <Each of={channels()} key={(channel) => `${runtimeKey()}:${channel.providerId}`}>{(channel) => (
          <NotificationChannelCard
            {...props.channelActions}
            testID={part(`channel-${channel().providerId}`)}
            channel={channel()}
            guest={guests().find((guest) => guest.id === channel().guestId) ?? null}
            onChanged={refreshChannels}
          />
        )}</Each>
        <Each of={extensionTrackers()} key={(entry) => `${runtimeKey()}:${entry.descriptor.id}`}>{(entry) => (
          <TrackerSettings
            {...props.trackerSettings?.(entry().descriptor)}
            testID={part(`tracker-${entry().descriptor.id}`)}
            extensionIconSrc={props.host?.iconSrcOf?.(entry().extension.guest)}
            descriptor={entry().descriptor}
            extension={entry().extension}
          />
        )}</Each>
      </SettingsSection>
    </If>
  );
}

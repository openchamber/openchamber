import { Text, View, computed, effect, signal, untracked } from "nsh";

import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import type { InstalledGuest } from "@/lib/guests/types";
import type { ConnectChannelFailureCode, ConnectChannelInput, NotificationChannel } from "@/lib/notifications/channels";
import type * as Channels from "@/lib/notifications/channels";
import { reportSettingsSaveState } from "@/lib/persistence";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { IntegrationCatalogCard, type IntegrationCatalogStatusTone } from "./integration-catalog-card";
import { SettingsStackedField } from "./settings-section";
import { toast } from "./toast";

type AuthenticatedAsset = Parameters<typeof guestPackageIconSrc>[2];

const typedOrigin = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
};

export type NotificationChannelCardProps = {
  channel: NotificationChannel;
  guest: InstalledGuest | null;
  onChanged: () => Promise<void>;
  connectNotificationChannel?: typeof Channels.connectNotificationChannel;
  disconnectNotificationChannel?: typeof Channels.disconnectNotificationChannel;
  authenticatedAsset?: AuthenticatedAsset;
  openExternalUrl?: (url: string) => Promise<boolean>;
  testID?: string;
};

const unavailable: typeof Channels.connectNotificationChannel = async () => ({ ok: false, code: "CHANNEL_UNAVAILABLE", message: null });
const notRemoved: typeof Channels.disconnectNotificationChannel = async () => false;
const openOutside = async (url: string): Promise<boolean> => (await openUrl(url)).opened;

type ChannelFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  masked?: boolean;
  placeholder?: string;
  info?: string;
  testID?: string;
};

function ChannelField(props: ChannelFieldProps) {
  return (
    <SettingsStackedField testID={props.testID ? `${props.testID}-field` : undefined} label={props.label} info={props.info} controlClass="w-full max-w-none">
      <Input
        testID={props.testID}
        masked={props.masked}
        value={props.value}
        onChange={(value) => props.onChange(value)}
        placeholder={props.placeholder}
        label={props.label}
        class="h-8 min-w-0 flex-1 rounded-md px-3"
        disabled={props.disabled}
      />
    </SettingsStackedField>
  );
}

export function NotificationChannelCard(props: NotificationChannelCardProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const iconSrc = () => {
    const guest = props.guest;
    const resolve = props.authenticatedAsset;
    return guest && resolve ? guestPackageIconSrc(guest.id, guest.icon, resolve) ?? undefined : undefined;
  };
  const open = signal(false);
  const isBusy = signal(false);
  const instance = signal(props.channel.account?.instance ?? "");
  const username = signal("");
  const token = signal("");
  const ownerRuntimeKey = getRuntimeKey();
  let mounted = true;
  effect(() => () => { mounted = false; });
  const isCurrent = () => mounted && getRuntimeKey() === ownerRuntimeKey;

  const storedInstance = computed(() => props.channel.account?.instance);
  effect(() => {
    const stored = storedInstance();
    if (stored) instance.set(stored);
  });

  const label = () => props.channel.channel.label;
  const account = () => props.channel.account;
  const connected = () => Boolean(account() && account()?.account.status === "valid");
  const needsAttention = () => Boolean(account() && account()?.account.status === "invalid");
  const instanceLabel = () => {
    const { instances } = props.channel.channel;
    return instances.kind === "user" ? instances.label : "";
  };
  const instancePlaceholder = () => {
    const { instances } = props.channel.channel;
    return (instances.kind === "user" ? instances.placeholder : undefined) ?? "https://";
  };
  const needsUsername = () => props.channel.channel.token.username;
  const accountName = () => {
    const current = account();
    return current ? (current.account.name || current.account.login || current.account.id) : "";
  };
  const createTokenUrl = () => {
    const { instances, token: tokenFormat } = props.channel.channel;
    const tokenOrigin = instances.kind === "fixed" ? instances.origin : (account()?.instance ?? typedOrigin(instance()));
    return tokenFormat.createPath && tokenOrigin ? `${tokenOrigin}${tokenFormat.createPath}` : null;
  };
  const statusLabel = () => (needsAttention()
    ? t("settings.integrations.channels.status.invalid")
    : connected()
      ? accountName() || t("settings.integrations.guests.status.connected")
      : t("settings.integrations.guests.status.notConnected"));
  const statusTone = (): IntegrationCatalogStatusTone => (needsAttention() ? "warning" : connected() ? "success" : "neutral");

  const failureText = (code: ConnectChannelFailureCode, message: string | null): string => {
    const name = label();
    switch (code) {
      case "TOKEN_REFUSED":
        return t("settings.integrations.channels.toast.tokenRefused", { name });
      case "TOKEN_REQUIRED":
        return t("settings.integrations.guests.toast.tokenRequired");
      case "USERNAME_REQUIRED":
        return t("settings.integrations.guests.toast.usernameRequired");
      case "USERNAME_INVALID":
        return t("settings.integrations.channels.toast.usernameInvalid", { name });
      case "INSTANCE_REQUIRED":
        return t("settings.integrations.channels.toast.instanceRequired");
      case "UNSUPPORTED_INSTANCE":
        return message || t("settings.integrations.channels.toast.unsupportedInstance", { name });
      case "CHANNEL_UNAVAILABLE":
        return t("settings.integrations.channels.toast.unavailable", { name: props.channel.name });
      default:
        return message || t("settings.integrations.channels.toast.connectFailed", { name });
    }
  };

  const connect = async (): Promise<void> => {
    if (!isCurrent()) return;
    const instances = props.channel.channel.instances;
    const nextToken = untracked(token).trim();
    if (!nextToken) {
      toast.error(t("settings.integrations.guests.toast.tokenRequired"));
      return;
    }
    if (needsUsername() && !untracked(username).trim()) {
      toast.error(t("settings.integrations.guests.toast.usernameRequired"));
      return;
    }
    if (instances.kind === "user" && !untracked(instance).trim()) {
      toast.error(t("settings.integrations.channels.toast.instanceRequired"));
      return;
    }
    isBusy.set(true);
    reportSettingsSaveState("saving");
    try {
      const input: ConnectChannelInput = { token: nextToken };
      if (needsUsername()) input.username = untracked(username).trim();
      if (instances.kind === "user") input.instance = untracked(instance).trim();
      const result = await (props.connectNotificationChannel ?? unavailable)(props.channel.providerId, input);
      if (!isCurrent()) return;
      if (!result.ok) {
        reportSettingsSaveState("error");
        toast.error(failureText(result.code, result.message));
        return;
      }
      token.set("");
      username.set("");
      reportSettingsSaveState("saved");
      toast.success(t("settings.integrations.guests.toast.connected", { name: label() }));
      await props.onChanged();
    } finally {
      if (isCurrent()) isBusy.set(false);
    }
  };

  const disconnect = async (): Promise<void> => {
    if (!isCurrent()) return;
    isBusy.set(true);
    try {
      const removed = await (props.disconnectNotificationChannel ?? notRemoved)(props.channel.providerId);
      if (!isCurrent()) return;
      if (!removed) {
        toast.error(t("settings.integrations.guests.toast.disconnectFailed", { name: label() }));
        return;
      }
      toast.success(t("settings.integrations.guests.toast.disconnected", { name: label() }));
      await props.onChanged();
    } finally {
      if (isCurrent()) isBusy.set(false);
    }
  };

  return (
    <IntegrationCatalogCard
      testID={props.testID}
      settingsItem={`integrations.channels.${props.channel.providerId}`}
      logo={(
        <GuestIcon
          icon={resolveGuestIconName(props.guest?.icon ?? "notification-3")}
          iconSrc={iconSrc()}
          class="size-5 text-foreground"
        />
      )}
      name={label()}
      description={t("settings.integrations.channels.description", { name: props.channel.name })}
      status={statusLabel()}
      statusTone={statusTone()}
      open={open()}
      onOpenChange={(next: boolean) => open.set(next)}
    >
      <View class="gap-3">
        <If when={account()}>
          <Text testID={id("account")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.integrations.channels.account", { account: accountName(), instance: account()?.instance ?? "" })}
          </Text>
        </If>
        <If when={needsAttention()}>
          <Text testID={id("attention")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
            {account()?.account.invalidReason === "instance-changed"
              ? t("settings.integrations.channels.invalid.movedHint", { name: label() })
              : t("settings.integrations.channels.invalid.hint", { name: label() })}
          </Text>
        </If>
        <If when={props.channel.channel.instances.kind === "user"}>
          <ChannelField testID={id("instance")} label={instanceLabel()} value={instance()} onChange={instance.set} disabled={isBusy()} placeholder={instancePlaceholder()} />
        </If>
        <If when={needsUsername()}>
          <ChannelField testID={id("username")} label={t("settings.integrations.guests.field.username")} value={username()} onChange={username.set} disabled={isBusy()} />
        </If>
        <ChannelField
          testID={id("token")}
          label={t("settings.integrations.guests.field.token")}
          info={t("settings.integrations.channels.field.token.info")}
          masked
          value={token()}
          onChange={token.set}
          disabled={isBusy()}
        />
        <If when={createTokenUrl() || props.channel.channel.token.scopes.length > 0}>
          <View class="flex-col items-start gap-0.5">
            <If when={createTokenUrl()}>
              <Button
                testID={id("create-token")}
                size="xs"
                variant="link"
                class="h-auto p-0"
                label={t("settings.sourceControl.token.create")}
                onPress={() => {
                  const url = untracked(createTokenUrl);
                  if (url) void (props.openExternalUrl ?? openOutside)(url);
                }}
              />
            </If>
            <If when={props.channel.channel.token.scopes.length > 0}>
              <Text testID={id("scopes")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {`${t("settings.integrations.channels.field.token.scopes")} `}
                <Text class="font-mono text-foreground">{props.channel.channel.token.scopes.join(", ")}</Text>
              </Text>
            </If>
          </View>
        </If>
        <View class="flex-row flex-wrap items-center gap-2">
          <If when={account()}>
            <Button
              testID={id("disconnect")}
              size="sm"
              variant="destructive"
              disabled={isBusy()}
              label={t("settings.integrations.guests.actions.disconnect")}
              onPress={() => void disconnect()}
            />
          </If>
          <Button testID={id("connect")} size="sm" disabled={isBusy()} onPress={() => void connect()}>
            <If when={isBusy()}><Icon name="loader-4" class="size-3.5 animate-spin" /></If>
            <Text>{account() ? t("settings.integrations.channels.actions.reconnect") : t("settings.integrations.guests.actions.connect")}</Text>
          </Button>
        </View>
      </View>
    </IntegrationCatalogCard>
  );
}

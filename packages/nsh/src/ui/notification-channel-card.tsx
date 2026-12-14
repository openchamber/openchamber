import { Text, View, effect, openUrl, signal, untracked } from "nsh";

import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import type { InstalledGuest } from "@/lib/guests/types";
import type { ConnectChannelFailureCode, ConnectChannelInput, NotificationChannel } from "@/lib/notifications/channels";
import type * as Channels from "@/lib/notifications/channels";
import { reportSettingsSaveState } from "@/lib/persistence";
import { getRuntimeKey } from "@/lib/runtime-switch";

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

  effect(() => {
    const storedInstance = props.channel.account?.instance;
    if (storedInstance) untracked(() => instance.set(storedInstance));
  });

  const label = () => props.channel.channel.label;
  const account = () => props.channel.account;
  const connected = () => Boolean(account() && account()?.account.status === "valid");
  const needsAttention = () => Boolean(account() && account()?.account.status === "invalid");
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

  const field = (key: string, labelText: string, value: () => string, onChange: (value: string) => void, extra: { placeholder?: string; info?: string } = {}) => (
    <SettingsStackedField testID={id(`${key}-field`)} label={labelText} info={extra.info} controlClass="w-full max-w-none">
      <Input
        testID={id(key)}
        value={value()}
        onChange={onChange}
        placeholder={extra.placeholder}
        label={labelText}
        class="h-8 min-w-0 flex-1 rounded-md px-3"
        disabled={isBusy()}
      />
    </SettingsStackedField>
  );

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
        {account() ? (
          <Text testID={id("account")} class="text-[12.5px] leading-[18px] text-muted-foreground">
            {t("settings.integrations.channels.account", { account: accountName(), instance: account()?.instance ?? "" })}
          </Text>
        ) : null}
        {needsAttention() ? (
          <Text testID={id("attention")} class="text-[12.5px] leading-[18px] text-status-warning">
            {account()?.account.invalidReason === "instance-changed"
              ? t("settings.integrations.channels.invalid.movedHint", { name: label() })
              : t("settings.integrations.channels.invalid.hint", { name: label() })}
          </Text>
        ) : null}
        {props.channel.channel.instances.kind === "user"
          ? field("instance", props.channel.channel.instances.label, instance, (value) => instance.set(value), {
            placeholder: props.channel.channel.instances.placeholder ?? "https://",
          })
          : null}
        {needsUsername() ? field("username", t("settings.integrations.guests.field.username"), username, (value) => username.set(value)) : null}
        {field("token", t("settings.integrations.guests.field.token"), token, (value) => token.set(value), { info: t("settings.integrations.channels.field.token.info") })}
        {createTokenUrl() || props.channel.channel.token.scopes.length > 0 ? (
          <View class="flex-col items-start gap-0.5">
            {createTokenUrl() ? (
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
            ) : null}
            {props.channel.channel.token.scopes.length > 0 ? (
              <Text testID={id("scopes")} class="text-[12.5px] leading-[18px] text-muted-foreground">
                {`${t("settings.integrations.channels.field.token.scopes")} `}
                <Text class="font-mono text-foreground">{props.channel.channel.token.scopes.join(", ")}</Text>
              </Text>
            ) : null}
          </View>
        ) : null}
        <View class="flex-row flex-wrap items-center gap-2">
          {account() ? (
            <Button
              testID={id("disconnect")}
              size="sm"
              variant="destructive"
              disabled={isBusy()}
              label={t("settings.integrations.guests.actions.disconnect")}
              onPress={() => void disconnect()}
            />
          ) : null}
          <Button testID={id("connect")} size="sm" disabled={isBusy()} onPress={() => void connect()}>
            {isBusy() ? <Icon name="loader-4" class="size-3.5 animate-spin" /> : null}
            <Text>{account() ? t("settings.integrations.channels.actions.reconnect") : t("settings.integrations.guests.actions.connect")}</Text>
          </Button>
        </View>
      </View>
    </IntegrationCatalogCard>
  );
}

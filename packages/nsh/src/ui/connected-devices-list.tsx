import { computed, Image, Text, View } from "nsh";

import type { PendingPairingRecord, RemoteClientRecord } from "@/lib/api/types";
import { hasRightToLeftText } from "@/lib/i18n/textDirection";
import type { formatDateTimeForPreference } from "@/lib/timeFormat";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type ConnectedDevicesListProps = {
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  loading: boolean;
  onRevoke: (client: RemoteClientRecord) => void;
  onCancelPending: (id: string) => void;
  formatDateTimeForPreference?: typeof formatDateTimeForPreference;
  testID?: string;
};

function isDesktop(client: RemoteClientRecord) {
  return client.clientKind === "desktop-local" || client.authMethod === "desktop";
}

function accessMethod(client: RemoteClientRecord) {
  if (isDesktop(client)) return "settings.machines.devices.byDesktop";
  switch (client.authMethod) {
    case "pairing": return "settings.machines.devices.byLink";
    case "password": return "settings.machines.devices.byPassword";
    case "passkey": return "settings.machines.devices.byPasskey";
    case "account-grant": return "settings.machines.devices.byAccount";
    case "open": return "settings.machines.devices.withoutPassword";
    default: return "settings.machines.devices.unknownMethod";
  }
}

function nameDirection(name: string) {
  const firstLetter = name.match(/\p{L}/u)?.[0];
  return firstLetter === undefined ? "inherit" : hasRightToLeftText(firstLetter) ? "rtl" : "ltr";
}

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const ROW = "flex-row min-h-11 items-center gap-2 py-1.5";
const DETAILS = "flex-row min-w-0 flex-1 items-baseline gap-2";
const NAME = "max-w-[60%] shrink-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium";
const BUTTON = "-me-1.5 shrink-0 !font-normal text-muted-foreground focus-visible:bg-interactive-hover";

export function ConnectedDevicesList(props: ConnectedDevicesListProps) {
  const timeFormatPreference = select(useUIStore, (state) => state.timeFormatPreference);
  const visible = computed(() => {
    const clients = props.clients;
    const pending = props.pending;
    const loading = props.loading;
    const now = new Date();
    const active = clients.filter((client) => !client.revokedAt && client.usable !== false
      && !(client.expiresAt && Date.parse(client.expiresAt) <= now.getTime()));
    const activeIds = new Set(active.map((client) => client.id));
    const rows = active.filter((client) => !client.issuedBy || !activeIds.has(client.issuedBy));
    return { rows, pending, loading, now };
  });
  const rowId = (kind: "client" | "pending", id: string) => props.testID && `${props.testID}-${kind}-${id}`;
  const partId = (id: string | undefined, part: string) => id && `${id}-${part}`;
  const metadata = (client: RemoteClientRecord) => {
    const method = t(accessMethod(client));
    const created = new Date(client.createdAt);
    if (!Number.isFinite(created.getTime()) || created.getTime() <= 0) return method;

    let since: string;
    if (created.toDateString() === visible().now.toDateString()) {
      const preference = timeFormatPreference();
      const options = { hour: "numeric", minute: "2-digit" } as const;
      since = props.formatDateTimeForPreference
        ? props.formatDateTimeForPreference(created.getTime(), preference, options)
        : new DateTimeFormat(currentIntlLocale(), {
          ...options,
          hour12: preference === "auto" ? undefined : preference === "12h",
        }).format(created);
    } else {
      since = new DateTimeFormat(currentIntlLocale(), { dateStyle: "medium" }).format(created);
    }
    return `${method} · ${t("settings.machines.devices.usesSince", { time: since })}`;
  };

  return () => {
    const { rows, pending, loading } = visible();
    if (rows.length === 0 && pending.length === 0) {
      return (
        <Text testID={props.testID} class={`self-stretch ${META}`}>
          {t(loading
            ? "settings.remoteInstances.clientAuth.state.loading"
            : "settings.remoteInstances.clientAuth.state.empty")}
        </Text>
      );
    }
    return (
      <View testID={props.testID} role="list" class="self-stretch bg-oc-tile rounded-xl px-3.5 py-1">
        {rows.map((client) => {
          const id = rowId("client", client.id);
          const name = client.authMethod === "account-grant" ? client.deviceName || client.label : client.label;
          const details = computed(() => metadata(client));
          return (
            <View testID={id} class={ROW}>
              <Image src={icons[isDesktop(client) ? "server" : "smartphone"]} accessibilityElementsHidden class="tint-current size-4 shrink-0 text-muted-foreground" />
              <View class={DETAILS}>
                <Text
                  testID={partId(id, "name")}
                  class={NAME}
                  style={{ direction: nameDirection(name) }}
                  tooltip={name ? <TooltipContent><Text>{name}</Text></TooltipContent> : undefined}
                >
                  {name}
                </Text>
                <Text testID={partId(id, "meta")} class={`min-w-0 truncate ${META}`}>{details()}</Text>
              </View>
              <Button
                testID={partId(id, "revoke")}
                variant="ghost"
                size="xs"
                class={`${BUTTON} hover:text-destructive`}
                accessibilityLabel={`${t("settings.machines.devices.revoke", { name })}. ${details()}`}
                label={t("settings.remoteInstances.clientAuth.actions.revoke")}
                onPress={() => props.onRevoke(client)}
              />
            </View>
          );
        })}
        {pending.map((entry) => {
          const id = rowId("pending", entry.id);
          const name = () => entry.label || t("settings.remoteInstances.clientAuth.field.labelPlaceholder");
          return (
            <View testID={id} class={ROW}>
              <Image src={icons.smartphone} accessibilityElementsHidden class="tint-current size-4 shrink-0 text-muted-foreground" />
              <View class={DETAILS}>
                <Text testID={partId(id, "name")} class={NAME} style={{ direction: nameDirection(name()) }}>
                  {name()}
                </Text>
                <Text testID={partId(id, "meta")} class={`min-w-0 truncate ${META}`}>
                  {t("settings.remoteInstances.clientAuth.state.pending")}
                </Text>
              </View>
              <Button
                testID={partId(id, "cancel")}
                variant="ghost"
                size="xs"
                class={`${BUTTON} hover:text-foreground`}
                label={t("settings.common.actions.cancel")}
                onPress={() => props.onCancelPending(entry.id)}
              />
            </View>
          );
        })}
      </View>
    );
  };
}

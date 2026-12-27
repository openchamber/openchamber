import { Clipboard, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { ClientAuthAPI } from "@/lib/api/types";
import {
  buildPairingConnectionPayload,
  encodeCompactPairingConnectionPayload,
  encodePairingConnectionPayload,
  normalizePairingCandidate,
} from "@/lib/connectionPayload";
import { hubPairingUrl, pairingTransportFor } from "@/components/sections/remote-instances/pairingTransport";
import type { PairingTransportOptions } from "@/components/sections/remote-instances/pairingTransport";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { AddDeviceFallbackOption } from "./add-device-fallback-option";
import { Button } from "./button";
import { textDirection } from "./composer-context-model";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SettingsInlineLink } from "./jev-access-note";
import { SettingsChipGroup, SettingsStackedField } from "./settings-section";
import { SettingsStackedPanels } from "./settings-stacked-panels";
import { t } from "../lib/i18n";

type Transport = "local" | "lan" | "relay";
type Result = { link: string; qr: string | null };

const COPIED_MS = 2_000;

const TRANSPORT_KEY = {
  relay: "settings.remoteInstances.clientAuth.addDevice.transport.relay",
  lan: "settings.remoteInstances.clientAuth.addDevice.transport.lan",
  local: "settings.remoteInstances.clientAuth.addDevice.transport.local",
} as const;

export type ConnectComputerDialogProps = {
  clientAuth: Pick<ClientAuthAPI, "createPairingSession">;
  options: PairingTransportOptions | null;
  startWithPhone?: boolean;
  onCreated: (id: string) => void;
  onClose: () => void;
  remoteMachines?: boolean;
  networkAccessBlocked?: boolean;
  isDesktopShell?: boolean;
  isDesktopLocalOriginActive?: boolean;
  fallbackOrigin?: string;
  qrDataUrl?: (text: string) => Promise<string>;
  testID?: string;
};

export function ConnectComputerDialog(props: ConnectComputerDialogProps) {
  const remoteMachines = () => props.remoteMachines ?? true;
  const phoneMode = signal(untracked(() => props.startWithPhone ?? false));
  const phone = () => phoneMode() || !remoteMachines();
  const selectedTransport = signal<Transport | null>(null);
  const transport = (): Transport => selectedTransport() ?? (props.options?.relayAvailable ? "relay" : props.options?.lanUrl ? "lan" : "local");
  const fallback = signal(true);
  const computerName = signal("");
  const phoneName = signal("");
  const creating = signal(false);
  const error = signal<string | null>(null);
  const result = signal<Result | null>(null);
  const copied = signal(false);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const submit = async () => {
    const options = props.options;
    if (!props.clientAuth.createPairingSession || !options || untracked(creating)) return;
    const isCurrentRuntime = captureRuntimeInstance();
    const asPhone = untracked(phone);
    creating.set(true);
    error.set(null);
    try {
      const address = asPhone ? null : hubPairingUrl(options, getRuntimeApiBaseUrl() || (props.fallbackOrigin ?? ""));
      if (!asPhone && !address && !options.relayAvailable) {
        error.set(t("settings.remoteInstances.clientAuth.addDevice.hubNeedsAddress"));
        return;
      }
      const deviceName = (asPhone ? untracked(phoneName) : untracked(computerName)).trim() || undefined;
      const { pairing, server } = await props.clientAuth.createPairingSession({
        label: deviceName,
        clientName: asPhone ? undefined : deviceName,
        allowedClientKinds: asPhone ? ["mobile", "desktop"] : ["hub"],
        ...pairingTransportFor(options, asPhone ? untracked(transport) : "relay", asPhone ? untracked(fallback) : false, address),
      });
      const payload = buildPairingConnectionPayload({
        pairingId: pairing.id,
        secret: pairing.secret,
        label: server.label,
        ...(!asPhone && server.serverId && { serverId: server.serverId }),
        fingerprint: pairing.fingerprint ?? undefined,
        expiresAt: pairing.expiresAt,
        candidates: server.candidates.flatMap((candidate) => normalizePairingCandidate(candidate) ?? []),
      });
      const encoded = encodePairingConnectionPayload(payload);
      const qr = asPhone && props.qrDataUrl ? await props.qrDataUrl(encodeCompactPairingConnectionPayload({ ...payload, fingerprint: undefined })) : null;
      if (isCurrentRuntime()) {
        result.set({ link: asPhone ? encoded : `${encoded}&computer=1`, qr });
        props.onCreated(pairing.id);
      }
    } catch (failure) {
      if (isCurrentRuntime()) error.set(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (isCurrentRuntime()) creating.set(false);
    }
  };

  const lanHint = (): JSX.Element => {
    const options = props.options;
    const desktop = props.isDesktopShell ?? false;
    if (!options || options.lanUrl || (desktop && !(props.isDesktopLocalOriginActive ?? false))) {
      return <Text>{t("settings.remoteInstances.clientAuth.addDevice.transport.lanHint")}</Text>;
    }
    if (!desktop) return <Text>{t("settings.remoteInstances.clientAuth.addDevice.transport.lanUnavailableServerHint")}</Text>;
    if (props.networkAccessBlocked) return <Text>{t("settings.openchamber.desktopNetwork.field.enterpriseBlocked")}</Text>;
    return (
      <Text>
        {t("settings.remoteInstances.clientAuth.addDevice.transport.lanNeedsDesktopAccess")}{" "}
        <SettingsInlineLink
          onClick={() => {
            props.onClose();
            useUIStore.getState().openSettingsAt("general", "sessions.desktop-ui-password");
          }}
        >
          {t("settings.remoteInstances.clientAuth.addDevice.transport.openNetworkSettings")}
        </SettingsInlineLink>
      </Text>
    );
  };

  const transportLabel = () => t("settings.remoteInstances.clientAuth.addDevice.transportLabel");
  const transports = (): Array<{ key: Transport; available: boolean; hint: JSX.Element }> => [
    { key: "relay", available: Boolean(props.options?.relayAvailable), hint: <Text>{t("settings.remoteInstances.clientAuth.addDevice.transport.relayHint")}</Text> },
    { key: "lan", available: Boolean(props.options?.lanUrl), hint: <Text>{t("settings.remoteInstances.clientAuth.addDevice.transport.lanHint")}</Text> },
    { key: "local", available: Boolean(props.options?.localUrl), hint: <Text>{t("settings.remoteInstances.clientAuth.addDevice.transport.localHint")}</Text> },
  ];
  const phoneDirections = () => t("settings.remoteInstances.clientAuth.addDevice.subtitle");
  const computerDirections = () => t("settings.machines.devices.computerDirections");
  const canCreate = () => {
    const options = props.options;
    if (!options) return false;
    if (!phone()) return true;
    const current = transport();
    return Boolean(current === "local" ? options.localUrl : current === "lan" ? options.lanUrl : options.relayAvailable);
  };

  const submitOnEnter = () => {
    if (canCreate()) void submit();
  };

  const copy = async () => {
    const current = untracked(result);
    if (!current) return;
    if ((await Clipboard.writeText(current.link)) === "failed") return;
    copied.set(true);
    setTimeout(() => copied.set(false), COPIED_MS);
  };

  const computerPanel = () => (
    <View class="gap-4">
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{computerDirections()}</Text>
      <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.devices.computerName")}>
        <Input
          testID={partID("computer-name")}
          value={computerName()}
          disabled={creating()}
          onChange={(value) => computerName.set(value)}
          onSubmit={submitOnEnter}
          placeholder={t("settings.machines.devices.hubNamePlaceholder")}
          label={t("settings.machines.devices.computerName")}
        />
      </SettingsStackedField>
    </View>
  );

  const phonePanel = () => (
    <View class="gap-4">
      {remoteMachines() ? <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{phoneDirections()}</Text> : null}
      <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.devices.phoneName")}>
        <Input
          testID={partID("phone-name")}
          value={phoneName()}
          disabled={creating()}
          onChange={(value) => phoneName.set(value)}
          onSubmit={submitOnEnter}
          placeholder={t("settings.machines.devices.phoneNamePlaceholder")}
          label={t("settings.machines.devices.phoneName")}
        />
      </SettingsStackedField>
      <SettingsStackedField
        label={transportLabel()}
        info={props.options && !props.options.lanUrl ? lanHint() : undefined}
        controlClass="max-w-none flex-col items-stretch gap-2"
      >
        <SettingsChipGroup
          testID={partID("transport")}
          class="self-start"
          value={transport()}
          accessibilityLabel={transportLabel()}
          options={transports().map(({ key, available, hint }) => ({
            value: key,
            label: t(TRANSPORT_KEY[key]),
            disabled: !props.options || !available || creating(),
            tooltip: available ? undefined : hint,
          }))}
          onChange={(value: Transport) => selectedTransport.set(value)}
        />
        <SettingsStackedPanels
          active={transport()}
          panels={transports().map(({ key, hint }) => [
            key,
            () => <View class="gap-1">
              <View class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{hint}</View>
              {props.options?.lanUrl ? (
                <AddDeviceFallbackOption transport={key} hasLanUrl checked={fallback()} onChange={(checked: boolean) => fallback.set(checked)} />
              ) : null}
            </View>,
          ])}
        />
      </SettingsStackedField>
    </View>
  );

  const form = () => (
    <View testID={partID("form")} class="gap-4">
      {remoteMachines() ? (
        <SettingsChipGroup
          testID={partID("kind")}
          value={phone() ? "phone" : "computer"}
          accessibilityLabel={t("settings.machines.devices.connectComputer")}
          options={[
            { value: "computer", label: t("settings.machines.devices.computerOption"), disabled: creating() },
            { value: "phone", label: t("settings.machines.devices.connectPhone"), disabled: creating() },
          ]}
          onChange={(value: "computer" | "phone") => {
            error.set(null);
            phoneMode.set(value === "phone");
          }}
        />
      ) : null}
      <View class="min-w-0">
        <SettingsStackedPanels
          active={phone() ? "phone" : "computer"}
          panels={[
            ["computer", computerPanel],
            ["phone", phonePanel],
          ]}
        />
      </View>
      <DialogFooter class="flex-row items-center justify-end">
        <View class="min-w-0 flex-1">
          <Text testID={partID("error")} accessibilityLiveRegion="polite" class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-destructive" style={{ direction: textDirection(error() ?? "") }}>
            {error() ?? ""}
          </Text>
        </View>
        <Button
          testID={partID("create")}
          class="shrink-0"
          disabled={creating() || !canCreate()}
          onPress={() => void submit()}
          label={phone() ? t("settings.remoteInstances.clientAuth.addDevice.create") : t("settings.machines.devices.createLink")}
        />
      </DialogFooter>
    </View>
  );

  const created = (current: Result) => (
    <View testID={partID("result")} class="min-h-0 flex-1 flex-col gap-3">
      {current.qr ? (
        <View class="min-h-0 flex-1 flex-row justify-center">
          <View testID={partID("qr")} role="image" accessibilityLabel={t("settings.remoteInstances.clientAuth.qrAlt")} class="w-64 max-w-full aspect-square">
            <Image src={current.qr} class="size-full rounded-md bg-white" />
          </View>
        </View>
      ) : null}
      <View class="flex-row items-center gap-2 rounded-md bg-tile-inset p-2">
        <View class="min-w-0 flex-1" style={{ direction: "ltr" }}>
          <Text testID={partID("link")} class="truncate font-mono text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {current.link}
          </Text>
        </View>
        <Button testID={partID("copy")} variant="outline" size="xs" class="shrink-0" onPress={() => void copy()}>
          <Icon name={copied() ? "check" : "file-copy"} class="size-3.5" />
          <Text>{copied() ? t("settings.remoteInstances.clientAuth.actions.copied") : t("settings.machines.devices.copyLink")}</Text>
        </Button>
      </View>
      <Button testID={partID("done")} size="xs" class="ms-auto mt-auto" onPress={props.onClose} label={t("settings.remoteInstances.clientAuth.addDevice.done")} />
    </View>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !untracked(creating)) props.onClose();
      }}
    >
      <DialogContent
        testID={props.testID}
        class="sm:max-w-lg"
        showCloseButton={!creating()}
        accessibilityDescription={!result() && remoteMachines() ? (phone() ? phoneDirections() : computerDirections()) : undefined}
      >
        <DialogHeader class="pe-6">
          <DialogTitle testID={partID("title")}>
            {remoteMachines() ? t("settings.machines.devices.connectComputer") : t("settings.machines.devices.connectPhoneAction")}
          </DialogTitle>
          {!result() && remoteMachines() ? null : (
            <DialogDescription testID={partID("description")}>
              {phone() ? (result() ? t("settings.remoteInstances.clientAuth.qrScanHint") : phoneDirections()) : computerDirections()}
            </DialogDescription>
          )}
        </DialogHeader>
        {result() ? created(result() ?? { link: "", qr: null }) : form()}
      </DialogContent>
    </Dialog>
  );
}

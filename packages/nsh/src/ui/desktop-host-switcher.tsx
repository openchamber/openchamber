import { Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { sshPhaseLabelKey, sshPhaseToHostStatus } from "@/components/desktop/desktopSshPhase";
import type { UpdatableMachine } from "@/hooks/useMachineUpdate";
import type { HostProbeResult } from "@/lib/desktopHosts";
import type { DesktopSshInstanceStatus } from "@/lib/desktopSsh";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MachineUpdateAction } from "./machine-update-action";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type HostStatus = HostProbeResult["status"];
type HostDisplayStatus = HostStatus | "checking" | null;
type SshPhase = DesktopSshInstanceStatus["phase"];

export type DesktopHostSwitcherRow = {
  id: string;
  label: string;
  url: string;
  local: boolean;
  ssh: boolean;
  relayOnly?: boolean;
  sshPhase?: SshPhase;
  probeStatus?: HostStatus | null;
  pending?: boolean;
  latencyMs?: number;
  viaRelay?: boolean;
  active: boolean;
  isDefault: boolean;
  opening?: boolean;
  machine?: UpdatableMachine | null;
};

export type DesktopHostSwitcherEdit = { id: string; label: string; url: string };

export type DesktopHostSwitcherModal = {
  open: boolean;
  kind: "ssh" | "check";
  hostId: string | null;
  hostLabel: string;
  phase: SshPhase | "idle";
  detail: string | null;
  error: string | null;
};

export type DesktopHostSwitcherDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embedded?: boolean;
  onHostSwitched?: () => void;
  hosts?: readonly DesktopHostSwitcherRow[];
  currentLabel?: string;
  defaultLabel?: string | null;
  desktopAvailable?: boolean;
  isLoading?: boolean;
  isProbing?: boolean;
  isSaving?: boolean;
  switchingHostId?: string | null;
  sshWindowConnectPending?: boolean;
  remoteBlocked?: boolean;
  error?: string;
  editing?: DesktopHostSwitcherEdit | null;
  switchModal?: DesktopHostSwitcherModal;
  hasLocalOrigin?: boolean;
  hidesOpenInNewWindow?: boolean;
  onRefresh?: () => void;
  onSwitch?: (hostId: string) => void;
  onConnectSsh?: (hostId: string) => void;
  onSetDefault?: (hostId: string) => void;
  onOpenInNewWindow?: (hostId: string) => void;
  onAddMachine?: () => void;
  onEditChange?: (edit: DesktopHostSwitcherEdit) => void;
  onCancelEdit?: () => void;
  onCommitEdit?: () => void;
  onSwitchToLocal?: () => void;
  onRetrySwitch?: () => void;
  onCancelSwitch?: () => void;
  onSwitchModalClose?: () => void;
  testID?: string;
};

const CLOSED_MODAL: DesktopHostSwitcherModal = {
  open: false,
  kind: "ssh",
  hostId: null,
  hostLabel: "",
  phase: "idle",
  detail: null,
  error: null,
};
const NO_HOSTS: readonly DesktopHostSwitcherRow[] = [];

const statusDotClass = (status: HostDisplayStatus): string => {
  if (status === "ok") return "bg-status-success";
  if (status === "auth" || status === "update-recommended") return "bg-status-warning";
  if (status === "incompatible" || status === "wrong-service" || status === "unreachable" || status === "relay-limit") return "bg-status-error";
  if (status === "checking") return "bg-status-info";
  return "bg-muted-foreground/40";
};

const statusTextClass = (status: HostDisplayStatus): string => {
  if (status === "ok") return "text-status-success";
  if (status === "auth" || status === "update-recommended") return "text-status-warning";
  if (status === "incompatible" || status === "wrong-service" || status === "unreachable" || status === "relay-limit") return "text-status-error";
  return "text-muted-foreground";
};

const isBlockedDisplayStatus = (status: HostDisplayStatus): boolean =>
  status === "unreachable" || status === "wrong-service" || status === "incompatible" || status === "relay-limit";

const STATUS_LABEL_KEYS = {
  ok: "desktopHostSwitcher.status.connected",
  auth: "desktopHostSwitcher.status.authRequired",
  checking: "desktopHostSwitcher.status.checking",
  "update-recommended": "desktopHostSwitcher.status.updateRecommended",
  incompatible: "desktopHostSwitcher.status.incompatible",
  "wrong-service": "desktopHostSwitcher.status.wrongService",
  unreachable: "desktopHostSwitcher.status.unreachable",
  "relay-limit": "desktopHostSwitcher.status.relayLimit",
} as const;

const statusLabel = (status: HostDisplayStatus): string => {
  if (status === null) return t("desktopHostSwitcher.status.unknown");
  const key = STATUS_LABEL_KEYS[status];
  return key ? t(key) : t("desktopHostSwitcher.status.unknown");
};

function IconAction(props: {
  label: string;
  tooltip: string;
  disabled?: boolean;
  onPress: () => void;
  class: string;
  testID?: string;
  children: JSX.Element;
}) {
  return (
    <Tooltip sideOffset={6} content={<Text>{props.tooltip}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ disabled: props.disabled === true }}
        disabled={props.disabled}
        onPress={props.onPress}
        class={`size-8 items-center justify-center rounded-md transition-colors hover:bg-interactive-hover ${props.class}`}
      >
        {props.children}
      </TooltipPressable>
    </Tooltip>
  );
}

export function DesktopHostSwitcherDialog(props: DesktopHostSwitcherDialogProps) {
  const isRuntimeConnected = select(useConfigStore, (state) => state.isConnected);
  const hosts = () => props.hosts ?? NO_HOSTS;
  const desktopAvailable = () => props.desktopAvailable ?? true;
  const modal = () => props.switchModal ?? CLOSED_MODAL;
  const maxHeight = () => windowSize().height * 0.7;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const statusOf = (host: DesktopHostSwitcherRow): HostDisplayStatus => {
    if (host.ssh) return sshPhaseToHostStatus(host.sshPhase);
    if (host.probeStatus) return host.probeStatus;
    if (host.active && isRuntimeConnected()) return "ok";
    return host.pending ? "checking" : null;
  };

  const statusLine = (host: DesktopHostSwitcherRow, kind: HostDisplayStatus) => {
    if (host.ssh) return t(sshPhaseLabelKey(host.sshPhase));
    let line = statusLabel(kind);
    if (kind === "ok" && host.latencyMs !== undefined && Number.isFinite(host.latencyMs)) {
      line += t("desktopHostSwitcher.status.ping", { ms: Math.max(0, Math.round(host.latencyMs)) });
    }
    if (host.viaRelay) line += ` · ${t("settings.remoteInstances.clientAuth.state.viaRelay")}`;
    return line;
  };

  const refreshDisabled = () => !desktopAvailable() || props.isLoading === true || props.isProbing === true;

  const row = (host: DesktopHostSwitcherRow) => {
    const kind = statusOf(host);
    const blocked = isBlockedDisplayStatus(kind);
    const editing = props.editing?.id === host.id;
    const switching = props.switchingHostId === host.id;
    const displayLabel = host.local ? t("desktopHostSwitcher.instance.local") : host.label;
    const displayUrl = host.relayOnly ? t("mobile.connect.relay.badge") : host.url;
    const showConnect = host.ssh && !host.local && (!host.sshPhase || host.sshPhase === "idle" || host.sshPhase === "error");
    return (
      <View
        testID={part(`host-${host.id}`)}
        class={cx(
          "group flex-row items-center gap-2 overflow-hidden rounded-md px-2.5 py-2",
          props.embedded && "rounded-xl px-3 py-2.5",
          props.embedded && host.active
            ? "bg-interactive-selection text-interactive-selection-foreground"
            : editing ? "bg-interactive-hover" : "hover:bg-interactive-hover",
        )}
      >
        <View
          testID={part(`switch-${host.id}`)}
          role="button"
          accessibilityLabel={t("desktopHostSwitcher.actions.switchToAria", { instance: displayLabel })}
          disabled={switching}
          onPress={() => props.onSwitch?.(host.id)}
          class={cx("min-w-0 flex-1 flex-row items-center gap-2", editing && "pointer-events-none opacity-70")}
        >
          <View class={`size-2 shrink-0 rounded-full ${statusDotClass(kind)}`} />
          <View class="min-w-0 flex-1 gap-0.5">
            <View class="min-w-0 flex-row items-center gap-1.5">
              <Text class="truncate text-[13.5px] leading-[20px] font-medium">{displayLabel}</Text>
              {host.active ? (
                <Text class="shrink-0 rounded border border-oc-edge bg-muted px-1 pb-px text-[12px] leading-[12px] text-muted-foreground">
                  {t("desktopHostSwitcher.header.current")}
                </Text>
              ) : null}
              {host.ssh ? (
                <Text class="shrink-0 rounded bg-status-info/10 px-1 pb-px text-[12px] leading-[12px] text-status-info">SSH</Text>
              ) : null}
            </View>
            <Text testID={part(`status-${host.id}`)} class={`truncate text-[12px] leading-[17px] ${statusTextClass(kind)}`}>
              {statusLine(host, kind)}
            </Text>
            <Text class="truncate font-mono text-[12px] leading-[17px] text-muted-foreground" style={{ direction: "ltr" }}>{displayUrl}</Text>
          </View>
        </View>

        <View class="shrink-0 flex-row items-center gap-2">
          {!host.local && host.machine ? <MachineUpdateAction machine={host.machine} variant="icon" /> : null}
          {host.ssh && !host.local ? (
            showConnect ? (
              <Button
                testID={part(`connect-${host.id}`)}
                variant="outline"
                size="sm"
                class="h-8 px-2.5"
                disabled={switching}
                onPress={() => props.onConnectSsh?.(host.id)}
              >
                {switching ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name="plug-2" class="size-4" />}
                <Text>{t("desktopHostSwitcher.actions.connect")}</Text>
              </Button>
            ) : (
              <View accessibilityElementsHidden class="pointer-events-none size-8 opacity-0" />
            )
          ) : null}
          <IconAction
            testID={part(`default-${host.id}`)}
            label={host.isDefault ? t("desktopHostSwitcher.actions.defaultInstanceAria") : t("desktopHostSwitcher.actions.setAsDefaultAria")}
            tooltip={host.isDefault ? t("desktopHostSwitcher.header.default") : t("desktopHostSwitcher.actions.setAsDefault")}
            disabled={props.isSaving === true || props.sshWindowConnectPending === true || (!host.isDefault && blocked)}
            onPress={() => props.onSetDefault?.(host.id)}
            class={host.isDefault ? "text-primary hover:text-primary/80" : "text-muted-foreground hover:text-primary/80"}
          >
            <Icon name={host.isDefault ? "star-fill" : "star"} class="size-4" />
          </IconAction>
          {props.hidesOpenInNewWindow ? null : <IconAction
            testID={part(`window-${host.id}`)}
            label={t("desktopHostSwitcher.actions.openInNewWindowAria")}
            tooltip={blocked ? t("desktopHostSwitcher.state.instanceUnreachable") : t("desktopHostSwitcher.actions.openInNewWindow")}
            disabled={blocked || switching || host.opening === true}
            onPress={() => props.onOpenInNewWindow?.(host.id)}
            class={blocked ? "text-muted-foreground/30" : "text-muted-foreground hover:text-foreground"}
          >
            {host.opening ? <Spinner class="size-4" /> : <Icon name="window" class="size-4" />}
          </IconAction>}
        </View>
      </View>
    );
  };

  const content = () => (
    <>
      {props.embedded ? (
        <View class="shrink-0 border-b border-interactive-border px-3 py-2">
          <View class="flex-row items-center justify-between gap-3">
            <View class="min-w-0 flex-row items-baseline gap-1.5 text-[13.5px] leading-[20px]">
              <Text class="font-medium text-foreground">{t("desktopHostSwitcher.header.current")}</Text>
              <Text class="max-w-[144px] truncate text-muted-foreground">{props.currentLabel ?? ""}</Text>
              {props.defaultLabel != null ? (
                <>
                  <Text class="text-muted-foreground/50">•</Text>
                  <Text class="font-medium text-foreground">{t("desktopHostSwitcher.header.default")}</Text>
                  <Text class="max-w-[144px] truncate text-muted-foreground">{props.defaultLabel}</Text>
                </>
              ) : null}
            </View>
            <View
              testID={part("refresh")}
              role="button"
              accessibilityLabel={t("desktopHostSwitcher.actions.refreshInstancesAria")}
              disabled={refreshDisabled()}
              onPress={() => props.onRefresh?.()}
              class="size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="refresh" class={cx("size-4", props.isProbing && "animate-spin")} />
            </View>
          </View>
        </View>
      ) : (
        <DialogHeader class="shrink-0">
          <DialogTitle icon="server">{t("desktopHostSwitcher.title")}</DialogTitle>
          <DialogDescription>{t("desktopHostSwitcher.description")}</DialogDescription>
        </DialogHeader>
      )}

      {!props.embedded ? (
        <View class="shrink-0 flex-row items-center justify-between gap-2">
          <View class="min-w-0 flex-row items-center gap-2">
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("desktopHostSwitcher.header.currentColon")}</Text>
            <Text class="truncate text-[13.5px] leading-[20px] text-foreground">{props.currentLabel ?? ""}</Text>
            {props.defaultLabel != null ? (
              <>
                <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("desktopHostSwitcher.header.currentDefaultColon")}</Text>
                <Text class="truncate text-[13.5px] leading-[20px] text-foreground">{props.defaultLabel}</Text>
              </>
            ) : null}
          </View>
          <View class="flex-row items-center gap-1">
            <Button testID={part("refresh")} size="sm" variant="ghost" disabled={refreshDisabled()} onPress={() => props.onRefresh?.()}>
              <Icon name="refresh" class={cx("size-4", props.isProbing && "animate-spin")} />
              <Text>{t("desktopHostSwitcher.actions.refresh")}</Text>
            </Button>
          </View>
        </View>
      ) : null}

      {!desktopAvailable() ? (
        <View class="shrink-0 rounded-lg border border-oc-edge bg-muted/20 p-3">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("desktopHostSwitcher.state.limitedOnPage")}</Text>
        </View>
      ) : null}

      <ScrollableOverlay
        testID={part("list")}
        outerClass="flex-1 min-h-0"
        contentClass={cx("gap-1", props.embedded && "gap-1.5 px-3 py-1")}
        disableHorizontal
      >
        {props.isLoading ? (
          <Text class="px-2 py-2 text-[14px] leading-[20px] text-muted-foreground">{t("desktopHostSwitcher.state.loading")}</Text>
        ) : (
          hosts().map(row)
        )}
      </ScrollableOverlay>

      {desktopAvailable() && props.editing && !hosts().find((host) => host.id === props.editing?.id)?.local ? (
        <View testID={part("edit")} class="shrink-0 rounded-lg border border-oc-edge bg-muted/20 p-3">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("desktopHostSwitcher.edit.title")}</Text>
            <View class="flex-row items-center gap-2">
              <Button variant="outline" size="sm" disabled={props.isSaving} onPress={() => props.onCancelEdit?.()} label={t("desktopHostSwitcher.actions.cancel")} />
              <Button size="sm" disabled={props.isSaving || props.sshWindowConnectPending} onPress={() => props.onCommitEdit?.()}>
                {props.isSaving ? <Icon name="loader-4" class="size-4 animate-spin" /> : null}
                <Text>{t("desktopHostSwitcher.actions.save")}</Text>
              </Button>
            </View>
          </View>
          <View class="mt-2 gap-2 sm:flex-row">
            <Input
              testID={part("edit-label")}
              class="flex-1"
              value={props.editing.label}
              onChange={(label) => {
                const edit = props.editing;
                if (edit) props.onEditChange?.({ ...edit, label });
              }}
              placeholder={t("desktopHostSwitcher.field.labelPlaceholder")}
              disabled={props.isSaving}
            />
            <Input
              testID={part("edit-url")}
              class="flex-1"
              value={props.editing.url}
              onChange={(url) => {
                const edit = props.editing;
                if (edit) props.onEditChange?.({ ...edit, url });
              }}
              placeholder={t("desktopHostSwitcher.field.urlPlaceholder")}
              disabled={props.isSaving}
            />
          </View>
        </View>
      ) : null}

      {props.remoteBlocked ? (
        <Text class="shrink-0 px-2 text-[12.5px] leading-[18px] text-muted-foreground">{t("settings.machines.policyOff")}</Text>
      ) : (
        <View class="shrink-0 border-t border-interactive-border">
          <View
            testID={part("add")}
            role="button"
            accessibilityLabel={t("settings.machines.add.title")}
            onPress={() => props.onAddMachine?.()}
            class="w-full flex-row items-center gap-2 px-2 py-2 text-muted-foreground transition-colors hover:bg-interactive-hover/30 hover:text-foreground"
          >
            <Icon name="add" class="size-4" />
            <Text class="text-[13.5px] leading-[20px]">{t("settings.machines.add.title")}</Text>
          </View>
        </View>
      )}

      {props.error ? <Text class="shrink-0 text-[12.5px] leading-[18px] text-status-error">{props.error}</Text> : null}
    </>
  );

  const switchDialog = () => (
    <Dialog
      open={modal().open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) return;
        if (props.switchingHostId) props.onCancelSwitch?.();
        else props.onSwitchModalClose?.();
      }}
    >
      <DialogContent testID={part("switch-dialog")} class="w-[448px] max-w-none">
        <DialogHeader>
          <View class="flex-row items-center gap-2">
            {modal().error ? <Icon name="loader-4" class="size-4" /> : <Spinner class="size-4" />}
            <DialogTitle>
              {t("desktopHostSwitcher.ssh.connectingTo", { host: modal().hostLabel || t("desktopHostSwitcher.ssh.instanceFallback") })}
            </DialogTitle>
          </View>
          <DialogDescription>
            {modal().error
              || (modal().kind === "check"
                ? t("desktopHostSwitcher.status.checking")
                : modal().detail || t(sshPhaseLabelKey(modal().phase === "idle" ? undefined : modal().phase)))}
          </DialogDescription>
        </DialogHeader>
        {modal().error ? (
          <View class="flex-row justify-end gap-2">
            {props.hasLocalOrigin ?? true ? (
              <Button testID={part("switch-to-local")} size="sm" variant="outline" onPress={() => props.onSwitchToLocal?.()} label={t("desktopHostSwitcher.actions.switchToLocal")} />
            ) : null}
            <Button testID={part("retry")} size="sm" disabled={!modal().hostId} onPress={() => props.onRetrySwitch?.()} label={t("desktopHostSwitcher.actions.retry")} />
          </View>
        ) : null}
      </DialogContent>
    </Dialog>
  );

  return (
    <>
      {props.embedded ? (
        <View testID={props.testID} class={`w-full max-h-[${maxHeight()}px] flex-col gap-2 overflow-hidden`}>
          {content()}
        </View>
      ) : (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent testID={props.testID} class={`w-[672px] max-w-none max-h-[${maxHeight()}px] flex-col gap-3 overflow-hidden`}>
            {content()}
          </DialogContent>
        </Dialog>
      )}
      {switchDialog()}
    </>
  );
}

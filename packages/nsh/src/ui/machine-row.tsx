import { computed, signal, Text, View } from "nsh";
import type { Accessor } from "nsh";

import { satelliteSummaryOf } from "@/components/sections/machines/satellite-readiness";
import type { SatelliteSummary } from "@/components/sections/machines/satellite-readiness";
import type { AccountWindowAction } from "@/components/sections/machines/useAccountWindows";
import type { Machine } from "@/lib/locations/nodes-api";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { normalizePath } from "@/lib/pathNormalization";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { AccountWindowNotice } from "./account-window-notice";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
} from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MachineAccountMenuItems, MachineAccountNotice } from "./machine-account-facts";
import type { MachineAccount } from "./machine-account-facts";
import { MachineUpdateAction, MachineUpdateStatus } from "./machine-update-action";
import type { MachineUpdateRequest, MachineUpdateState } from "./machine-update-action";
import { NumberInput } from "./number-input/number-input";
import { SatelliteProjects } from "./satellite-projects";
import { SETTINGS_NUMBER_INPUT_CLASS } from "./settings-section";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

const reachDot = {
  online: "bg-status-success",
  checking: "bg-status-info",
  unreachable: "bg-status-error",
  needs_update: "bg-status-warning",
  refused: "bg-status-error",
} satisfies Record<Machine["reach"], string>;

const satelliteTone = {
  ready: "bg-status-success-background text-status-success-text",
  stale: "bg-status-warning-background text-status-warning-text",
  cloning: "bg-status-info-background text-status-info-text",
  unknown: "bg-status-info-background text-status-info-text",
  needs_sign_in: "bg-status-warning-background text-status-warning-text",
  failed: "bg-status-error-background text-status-error-text",
  files_refused: "bg-status-error-background text-status-error-text",
  sending_files: "bg-status-info-background text-status-info-text",
  removing: "bg-status-info-background text-status-info-text",
} satisfies Record<SatelliteSummary | "unknown", string>;

export interface MachineWindowControls {
  label: string;
  address: string;
  status: { reach: Machine["reach"]; text: string } | null;
  isDefault: boolean;
  connection?: { connected: boolean; toggle: () => void };
  switchTo: () => void;
  openWindow: () => void;
  setDefault: () => void;
  edit: () => void;
  remove: () => Promise<void>;
}

export type MachineLocalProject = {
  id: string;
  label?: string;
  normalizedPath: string;
  displayLabel: string;
};

export type MachineCheckout = {
  directory: string;
  machinePath: string;
  project: MachineLocalProject;
};

export type MachineNodeProject = {
  path: string;
  identity: string | null;
};

export type MachineNotice = "offline" | "revoked" | "account-access-revoked" | null;

export type MachineErrorText = { text: string | null; diagnostic?: string };

export type MachineWorkRequest = { kind: "use-project"; directory: string; label: string; machineId: string };

type NoticeKey = "machineWork.accountMachines.refused" | "settings.machines.revoked" | "settings.machines.offline";

type MachineChange = (previous: Machine | undefined) => Machine | null | undefined;

export type MachineRowUpdate = { state: Accessor<MachineUpdateState>; request: MachineUpdateRequest };

export type MachineRowProps = {
  machine: Machine | null;
  controls?: MachineWindowControls[];
  onChange: (id: string, change: MachineChange) => void;
  onSetUpAccount?: (() => void) | undefined;
  onPairAgain?: () => void;
  accountWindow?: AccountWindowAction | null;
  account?: MachineAccount | null;
  accountPending?: boolean;
  isMobile?: boolean;
  localProjects?: MachineLocalProject[];
  nodeProjects?: MachineNodeProject[];
  checkouts?: MachineCheckout[];
  hubDetails?: { compactText: string; title: string } | null;
  notice?: MachineNotice;
  projects?: NonNullable<Machine["projects"]>;
  canOpenHere?: boolean;
  machineError?: MachineErrorText;
  machineUpdate?: (hub: Accessor<Machine | null>, onMachineChange: (machine: Machine) => void) => MachineRowUpdate;
  requestErrorText?: (failure: Error) => MachineErrorText;
  retryMachine?: (id: string) => Promise<{ node: Machine }>;
  removeMachine?: (id: string) => Promise<{ revoked: boolean }>;
  updateMachine?: (id: string, input: { name: string } | { auto: boolean } | { slots: number }) => Promise<{ ok: true }>;
  revealMachineCheckout?: (project: { id: string }, checkout: string) => void;
  openMachineWorkDialog?: (request: MachineWorkRequest) => void;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const unavailable = () => Promise.reject(new Error("unavailable"));

type OpenDialog = "rename" | "remove" | "slots" | null;

export function MachineRow(props: MachineRowProps) {
  const dialog = signal<OpenDialog>(null);
  const busy = signal(false);
  const name = signal("");
  const slotCount = signal(1);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const controls = () => props.controls ?? [];
  const machine = () => props.machine;
  const hub = () => (props.machine?.linked ? props.machine : null);
  const primary = () => controls()[0];
  const update = props.machineUpdate?.(hub, (next) => props.onChange(next.id, () => next));
  const displayName = () => props.machine?.name ?? primary()?.label ?? "";

  const run = async (work: () => Promise<MachineChange>) => {
    if (busy()) return;
    const isCurrentRuntime = captureRuntimeInstance();
    busy.set(true);
    try {
      const change = await work();
      if (!isCurrentRuntime()) return;
      const current = props.machine;
      if (current) props.onChange(current.id, change);
      dialog.set(null);
    } catch (failure) {
      if (isCurrentRuntime()) {
        const { text, diagnostic } = (failure instanceof Error ? props.requestErrorText?.(failure) : undefined) ?? { text: t("settings.machines.requestFailed") };
        toast.error(text ?? t("settings.machines.requestFailed"), { description: diagnostic });
      }
    } finally {
      busy.set(false);
    }
  };

  const retry = () => {
    const current = props.machine;
    if (current) void run(async () => {
      const { node } = await (props.retryMachine ?? unavailable)(current.id);
      return () => node;
    });
  };

  const submit = () => {
    const current = props.machine;
    const kind = dialog();
    if (kind === "remove") {
      void run(async () => {
        if (current) {
          const { revoked } = await (props.removeMachine ?? unavailable)(current.id);
          if (!revoked) toast.warning(t("settings.machines.removedWithoutRevocation", { name: displayName() }));
        }
        for (const entry of controls()) await entry.remove();
        return () => null;
      });
    }
    if (kind === "slots" && current) {
      const count = slotCount();
      void run(async () => {
        await (props.updateMachine ?? unavailable)(current.id, { slots: count });
        return (previous) => previous && { ...previous, slots: previous.slots && { ...previous.slots, total: count, free: Math.max(0, count - previous.slots.busy) } };
      });
    }
    const next = name().trim();
    if (kind === "rename" && current && next) {
      void run(async () => {
        await (props.updateMachine ?? unavailable)(current.id, { name: next });
        return (previous) => previous && { ...previous, name: next };
      });
    }
  };

  const addProject = (project: MachineLocalProject) => {
    const current = hub();
    if (!current) return;
    props.openMachineWorkDialog?.({ kind: "use-project", directory: project.normalizedPath, label: project.displayLabel, machineId: current.id });
  };

  const derived = computed(() => {
    const current = machine();
    const linked = hub();
    const entries = controls();
    const first = primary();
    const name0 = displayName();
    const localProjects = props.localProjects ?? [];
    const checkouts = props.checkouts ?? [];
    const fromAccount = current?.source === "account";
    const direct = current?.routes.find((route) => route.kind === "direct");
    const openUrl = first ? undefined : direct?.url ?? undefined;
    const canOpenHere = openUrl !== undefined && props.canOpenHere === true;
    const online = linked?.reach === "online";
    const hubDetails = linked ? props.hubDetails ?? null : null;
    const details = hubDetails?.compactText ?? entries.map((entry) => entry.address).join(" · ");
    const notice = props.notice ?? null;
    const noticeKey: NoticeKey = notice === "revoked"
      ? (fromAccount ? "machineWork.accountMachines.refused" : "settings.machines.revoked")
      : "settings.machines.offline";
    const projects = linked ? props.projects ?? [] : [];
    const keptIdentities = new Set(linked?.satellite.map((project) => project.identity));
    const keptDirectories = new Set([
      ...(linked?.satellite.map((project) => normalizePath(project.directory)) ?? []),
      ...(linked?.projects?.filter((project) => project.identity && keptIdentities.has(project.identity)).map((project) => normalizePath(project.directory)) ?? []),
      ...(props.nodeProjects?.filter((project) => project.identity && keptIdentities.has(project.identity)).map((project) => normalizePath(project.path)) ?? []),
    ]);
    const linkedProjectPaths = new Set(checkouts.map((checkout) => normalizePath(checkout.machinePath)));
    const needsUpdate = current !== null && !linked && current.reach === "needs_update";
    const reach = linked || !first?.status ? current?.reach ?? "checking" : first.status.reach;
    const reachText = linked || !first?.status ? t(`settings.machines.reach.${reach}`) : first.status.text;
    const sshNotConnected = current?.errorCode === "ssh_not_connected";
    const error = online || sshNotConnected || notice !== null || (current && !linked && first) ? null
      : props.machineError ?? { text: current?.error ?? null };
    const satelliteSummary = linked ? satelliteSummaryOf(linked.satellite, Date.now()) : null;
    const expandable = linked !== null && (linked.projects !== null || linked.satellite.length > 0 || online);
    const firstCheckout = checkouts.find((checkout) => checkout.project.id === activeProjectId()) ?? checkouts[0];
    const canOfferAddProject = linked !== null && (props.nodeProjects !== undefined || linked.projects?.length === 0);
    const openLabel = t("sessions.sidebar.machines.remoteOpen", { machine: name0 });
    const addLabel = t("settings.machines.addProject", { machine: name0 });
    const visibleLinkedCheckouts = checkouts.filter((checkout) => !keptDirectories.has(normalizePath(checkout.machinePath)));
    const visibleUnlinkedProjects = projects.filter((project) => !linkedProjectPaths.has(normalizePath(project.directory)));
    const hasVisibleProjects = visibleLinkedCheckouts.length > 0 || visibleUnlinkedProjects.length > 0;
    const slots = online ? linked?.slots : undefined;
    const errorText = error?.text ?? null;
    return {
      current, linked, entries, first, name0, localProjects, fromAccount, openUrl, canOpenHere, online, hubDetails, details,
      notice, noticeKey, needsUpdate, reach, reachText, sshNotConnected, error, errorText, satelliteSummary, expandable,
      firstCheckout, canOfferAddProject, openLabel, addLabel, visibleLinkedCheckouts, visibleUnlinkedProjects, hasVisibleProjects, slots,
    };
  });


  return () => {
    const {
      current, linked, entries, first, name0, localProjects, fromAccount, openUrl, canOpenHere, online, hubDetails, details,
      notice, noticeKey, needsUpdate, reach, reachText, sshNotConnected, error, errorText, satelliteSummary, expandable,
      firstCheckout, canOfferAddProject, openLabel, addLabel, visibleLinkedCheckouts, visibleUnlinkedProjects, hasVisibleProjects, slots,
    } = derived();
    return (
      <View testID={props.testID} class="grow min-w-0 gap-3 rounded-xl bg-oc-tile p-3.5">
        <View class="flex-row items-start gap-2">
          <View class="min-w-0 flex-1 gap-0.5">
            <View class="min-h-7 min-w-0 flex-row items-center gap-1.5">
              <Icon name="server" class="size-4 shrink-0 text-muted-foreground" />
              <Text
                testID={id("name")}
                class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium"
                tooltip={name0 ? <TooltipContent><Text>{name0}</Text></TooltipContent> : undefined}
              >
                {name0}
              </Text>
              <View
                testID={id("reach")}
                class={cx("size-1.5 shrink-0 rounded-full", reachDot[reach])}
                role="image"
                accessibilityLabel={reachText}
                tooltip={<TooltipContent><Text>{reachText}</Text></TooltipContent>}
              />
              {entries.some((entry) => entry.isDefault) ? (
                <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("desktopHostSwitcher.header.default")}</Text>
              ) : null}
              {satelliteSummary ? (
                <Text testID={id("satellite")} class={cx("shrink-0 rounded-full px-1.5 py-0.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium", satelliteTone[satelliteSummary])}>
                  {satelliteSummary === "ready"
                    ? t(linked?.satellite.length === 1 ? "settings.machines.satellite.readyOne" : "settings.machines.satellite.readyMany", { count: linked?.satellite.length ?? 0 })
                    : satelliteSummary === "removing" || satelliteSummary === "sending_files" || satelliteSummary === "files_refused"
                      ? t(`settings.machines.satellite.state.${satelliteSummary}`)
                      : t(`settings.machines.satellite.summary.${satelliteSummary}`)}
                </Text>
              ) : null}
            </View>
            {details || errorText ? (
              <Text
                testID={id("details")}
                class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
                tooltip={hubDetails?.title || details ? <TooltipContent><Text>{hubDetails?.title || details}</Text></TooltipContent> : undefined}
              >
                {errorText ? <Text class="text-status-error-text">{`${errorText}${details ? " · " : ""}`}</Text> : null}
                <Text>{details}</Text>
              </Text>
            ) : null}
            {current?.removal === "pending" ? (
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning-text">{t("settings.machines.removalPending", { name: name0 })}</Text>
            ) : null}
            {sshNotConnected ? (
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning-text">{t("settings.machines.connectForSessions")}</Text>
            ) : null}
            {needsUpdate ? (
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning-text">{t("settings.machines.updateForSessions", { name: name0 })}</Text>
            ) : null}
            {linked ? <MachineUpdateStatus machine={linked} updateState={update?.state()} /> : null}
            {error?.diagnostic ? (
              <Text
                class="truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
                style={{ direction: "ltr" }}
                tooltip={<TooltipContent><Text>{error.diagnostic}</Text></TooltipContent>}
              >
                {error.diagnostic}
              </Text>
            ) : null}
            <AccountWindowNotice action={props.accountWindow} name={name0} />
          </View>
          {linked ? (
            <MachineUpdateAction machine={linked} variant="row" className="mt-0.5" updateState={update?.state()} requestUpdate={update?.request} />
          ) : null}
          <DropdownMenu
            align="end"
            trigger={(
              <Button
                testID={id("actions")}
                size={props.isMobile ? "icon" : "xs"}
                variant="ghost"
                class="-me-1.5 shrink-0"
                disabled={busy()}
                accessibilityLabel={t("settings.machines.actions", { name: name0 })}
              >
                <Icon name="more" class="size-4" />
              </Button>
            )}
          >
            {firstCheckout ? (
              <DropdownMenuItem label={openLabel} onSelect={() => props.revealMachineCheckout?.(firstCheckout.project, firstCheckout.directory)} />
            ) : canOfferAddProject ? (
              localProjects.length <= 1 ? (
                <DropdownMenuItem
                  label={addLabel}
                  disabled={localProjects.length === 0}
                  onSelect={() => {
                    const only = localProjects[0];
                    if (only) addProject(only);
                  }}
                />
              ) : (
                <DropdownMenuSub label={addLabel}>
                  {localProjects.map((project) => (
                    <DropdownMenuItem label={project.displayLabel} onSelect={() => addProject(project)} />
                  ))}
                </DropdownMenuSub>
              )
            ) : null}
            {entries.map((entry, index) => [
              entries.length > 1 ? <DropdownMenuLabel label={entry.address} /> : null,
              <DropdownMenuItem label={t("settings.machines.window.switch")} onSelect={entry.switchTo} />,
              <DropdownMenuItem label={t("settings.machines.open")} onSelect={entry.openWindow} />,
              entry.connection ? (
                <DropdownMenuItem
                  label={t(entry.connection.connected ? "settings.remoteInstances.sidebar.actions.disconnect" : "settings.remoteInstances.sidebar.actions.connect")}
                  onSelect={entry.connection.toggle}
                />
              ) : null,
              <DropdownMenuCheckboxItem
                label={t("settings.machines.window.startHere")}
                checked={entry.isDefault}
                onCheckedChange={() => entry.setDefault()}
              />,
              <DropdownMenuItem label={t("settings.machines.window.edit")} onSelect={entry.edit} />,
            ])}
            {props.accountWindow ? (
              <DropdownMenuItem
                label={t(first ? "settings.machines.window.reconnect" : "settings.machines.window.switch")}
                disabled={props.accountWindow.disabled}
                onSelect={props.accountWindow.open}
              />
            ) : null}
            {current && (first || props.accountWindow) ? <DropdownMenuSeparator /> : null}
            {current ? (
              <DropdownMenuItem
                testID={id("rename")}
                label={t("settings.machines.rename")}
                onSelect={() => {
                  name.set(name0);
                  dialog.set("rename");
                }}
              />
            ) : null}
            {linked ? (
              <DropdownMenuCheckboxItem
                label={t("settings.machines.auto")}
                description={t("settings.machines.autoInfo")}
                checked={linked.auto}
                onCheckedChange={(auto) => void run(async () => {
                  await (props.updateMachine ?? unavailable)(linked.id, { auto });
                  return (previous) => previous && { ...previous, auto };
                })}
              />
            ) : null}
            {linked ? (
              <DropdownMenuItem
                testID={id("slots")}
                label={t("settings.machines.slotsEdit")}
                disabled={!online || !linked.slots}
                onSelect={() => {
                  slotCount.set(linked.slots?.total ?? 1);
                  dialog.set("slots");
                }}
              />
            ) : null}
            {current && !online ? <DropdownMenuItem testID={id("retry")} label={t("settings.machines.retry")} onSelect={retry} /> : null}
            {openUrl ? (canOpenHere
              ? <DropdownMenuItem label={t("settings.machines.openTab")} onSelect={() => props.openExternalUrl?.(openUrl)} />
              : <DropdownMenuItem label={t("settings.machines.openTabUnavailable", { name: name0 })} disabled />) : null}
            {props.account ? <DropdownMenuSeparator /> : null}
            <MachineAccountMenuItems account={props.account} />
            <DropdownMenuSeparator />
            <DropdownMenuItem testID={id("remove")} variant="destructive" label={t("settings.machines.remove")} onSelect={() => dialog.set("remove")} />
          </DropdownMenu>
        </View>
        {notice ? (
          <View testID={id("notice")} class="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Text class="min-w-0 max-w-full shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error-text">
              {notice === "account-access-revoked"
                ? t("settings.machines.error.account_access_revoked", { machine: name0 })
                : t(noticeKey, { name: name0 })}
            </Text>
            {notice === "revoked" && !fromAccount && props.onPairAgain ? (
              <Button testID={id("pair-again")} size="xs" variant="outline" label={t("settings.machines.pairAgain")} onPress={props.onPairAgain} />
            ) : null}
            {notice === "offline" || fromAccount ? (
              <Button
                testID={id("check-again")}
                size="xs"
                variant="outline"
                disabled={busy()}
                label={t(notice === "offline" ? "settings.machines.checkAgain" : "settings.machines.retry")}
                onPress={retry}
              />
            ) : null}
          </View>
        ) : null}
        {slots ? <SlotMeter testID={id("slots-meter")} slots={slots} /> : null}
        {expandable && linked && hasVisibleProjects ? (
          <View class="flex-row flex-wrap items-center gap-1.5">
            {visibleLinkedCheckouts.map((checkout) => (
              <View
                testID={id(`checkout-${checkout.project.id}`)}
                role="button"
                accessibilityLabel={checkout.project.displayLabel}
                class="h-6 max-w-full flex-row items-center gap-1.5 rounded-md bg-tile-inset px-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground hover:text-foreground/80"
                onPress={() => props.revealMachineCheckout?.(checkout.project, checkout.directory)}
              >
                <Icon name="folder" class="size-3.5 shrink-0 text-muted-foreground" />
                <Text class="min-w-0 shrink truncate">{checkout.project.displayLabel}</Text>
              </View>
            ))}
            {visibleUnlinkedProjects.map((project) => (
              <View
                testID={id(`project-${project.name}`)}
                class="h-6 max-w-full flex-row items-center gap-1.5 rounded-md bg-tile-inset px-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
                tooltip={<TooltipContent><Text>{project.identity ?? project.name}</Text></TooltipContent>}
              >
                <Icon name="folder" class="size-3.5 shrink-0" />
                <Text class="min-w-0 shrink truncate">{project.name}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {expandable && linked ? <SatelliteProjects machine={linked} onChange={props.onChange} /> : null}
        <MachineAccountNotice account={props.account} pending={props.accountPending ?? false} onSetUp={props.onSetUpAccount} />
        <Dialog open={dialog() !== null} onOpenChange={(open) => { if (!open && !busy()) dialog.set(null); }}>
          <DialogContent testID={id("dialog")} class="sm:max-w-md" showCloseButton={!busy()}>
            <DialogHeader>
              <DialogTitle>
                {dialog() === "remove"
                  ? t("settings.machines.removeTitle", { name: name0 })
                  : dialog() === "slots" ? t("settings.machines.slotsEditTitle", { name: name0 }) : t("settings.machines.rename")}
              </DialogTitle>
              {dialog() === "remove" ? (
                <DialogDescription>{t(first ? "settings.machines.removeDescriptionWindow" : "settings.machines.removeDescription")}</DialogDescription>
              ) : null}
              {dialog() === "slots" ? <DialogDescription>{t("settings.machines.slotsEditInfo", { name: name0 })}</DialogDescription> : null}
            </DialogHeader>
            <View class="gap-4">
              {dialog() === "slots" ? (
                <NumberInput
                  testID={id("slots-input")}
                  value={slotCount()}
                  min={1}
                  max={64}
                  disabled={busy()}
                  label={t("settings.machines.slots.labelPlain")}
                  inputClass={SETTINGS_NUMBER_INPUT_CLASS}
                  onValueChange={(value) => slotCount.set(Math.round(value))}
                />
              ) : null}
              {dialog() === "rename" ? (
                <Input
                  testID={id("name-input")}
                  value={name()}
                  label={t("settings.machines.name")}
                  disabled={busy()}
                  onChange={(value) => name.set(value.slice(0, 80))}
                  onSubmit={submit}
                />
              ) : null}
              <DialogFooter>
                <Button testID={id("cancel")} variant="outline" label={t("settings.machines.cancel")} disabled={busy()} onPress={() => dialog.set(null)} />
                <Button
                  testID={id("submit")}
                  variant={dialog() === "remove" ? "destructive" : "default"}
                  label={dialog() === "remove" ? t("settings.machines.remove") : t("settings.machines.save")}
                  disabled={busy() || (dialog() === "rename" && !name().trim())}
                  onPress={submit}
                />
              </DialogFooter>
            </View>
          </DialogContent>
        </Dialog>
      </View>
    );
  };
}

type SlotMeterProps = {
  slots: NonNullable<Machine["slots"]>;
  testID?: string;
};

function SlotMeter(props: SlotMeterProps) {
  return () => {
    const { slots } = props;
    if (slots.busy === 0) {
      return (
        <Text testID={props.testID} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {t("settings.machines.slots.idle", { total: slots.total })}
        </Text>
      );
    }
    const busyShare = Math.min(1, slots.busy / slots.total);
    return (
      <View testID={props.testID} class="flex-row items-center gap-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        <View class="relative h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-tile-inset" accessibilityElementsHidden>
          <View class="absolute inset-y-0 start-0 rounded-full bg-status-info" style={{ width: `${busyShare * 100}%` }} />
        </View>
        <Text class="tabular-nums">{t("settings.machines.slots.running", { busy: slots.busy, total: slots.total })}</Text>
      </View>
    );
  };
}

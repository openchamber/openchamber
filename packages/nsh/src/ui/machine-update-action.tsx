import { cleanup, effect, inputModality, keymap, platform, signal, Text, View, computed } from "nsh";
import type { JSX } from "nsh";

import type { UpdatableMachine } from "@/hooks/useMachineUpdate";
import type { MachineUpdateCheck, MachineUpdateRun } from "@/lib/locations/machine-update";
import type { Machine } from "@/lib/locations/nodes-api";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

export type MachineUpdateState = {
  support?: "remote" | "on-machine" | null;
  check?: MachineUpdateCheck | null;
  run?: MachineUpdateRun | null;
};

export type MachineUpdateRequest = (machine: UpdatableMachine, onMachineChange?: (machine: Machine) => void) => void;
export type MachineUpdatePending = { name: string; busy: number; start: () => void };

type MachineProps = {
  machine: UpdatableMachine;
  updateState?: MachineUpdateState;
  className?: string;
  testID?: string;
};

type Status = { text: string; tone?: "warning" | "error"; running?: boolean };

function failedStatus(machine: string, run: Extract<MachineUpdateRun, { phase: "failed" }>) {
  if (run.reason === "install") {
    return run.version
      ? t("machineUpdate.failure.installVersion", { machine, version: run.version })
      : t("machineUpdate.failure.install", { machine });
  }
  if (run.reason === "unchanged" && run.version) return t("machineUpdate.failure.unchanged", { machine, version: run.version });
  if (run.reason === "timeout") return t("machineUpdate.failure.timeout", { machine });
  return run.error ?? t("machineUpdate.failure.request", { machine });
}

function blockedStatus(machine: string, check: Extract<MachineUpdateCheck, { kind: "blocked" }>) {
  if (check.block === "enterprise") return t("machineUpdate.blocked.enterprise", { machine });
  if (check.block === "opencode-version" && check.requiredOpenCode) {
    return t("machineUpdate.blocked.openCode", { machine, version: check.requiredOpenCode });
  }
  return t("machineUpdate.blocked.onMachine", { machine, latest: check.latest ?? "" });
}

function statusFor(machine: string, progressOnly: boolean, state?: MachineUpdateState): Status | null {
  const { support, check, run } = state ?? {};
  if (run?.phase === "installing") return { text: t("machineUpdate.status.installing", { machine }), running: true };
  if (run?.phase === "restarting") return { text: t("machineUpdate.status.restarting", { machine }), running: true };
  if (run?.phase === "queued") return { text: t("machineUpdate.status.queued", { machine }) };
  if (run?.phase === "failed") return { text: failedStatus(machine, run), tone: "error" };
  if (progressOnly) return null;
  if (support === "on-machine") return { text: t("machineUpdate.onMachineOnce", { machine }), tone: "warning" };
  if (check?.kind === "available") return { text: t("machineUpdate.status.available", { current: check.current, latest: check.latest }) };
  if (check?.kind === "blocked") return { text: blockedStatus(machine, check), tone: "warning" };
  return null;
}

export function MachineUpdateStatus(props: MachineProps & { progressOnly?: boolean }) {
  const status = computed(() => statusFor(props.machine.name, props.progressOnly ?? false, props.updateState));
  const running = computed(() => status()?.running === true);
  return (
    <If when={status()?.text}>
      {(text) => (
        <Text
          testID={props.testID}
          accessibilityLabel={text()}
          accessibilityLiveRegion="polite"
          class={cx(
            "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
            status()?.tone === "error" ? "text-status-error-text" : status()?.tone === "warning" ? "text-status-warning-text" : "text-muted-foreground",
            props.className,
          )}
          style={{ direction: textDirection(text()) }}
        >
          {text()}
          {running() ? <BusyDots /> : null}
        </Text>
      )}
    </If>
  );
}

function UpdateHint(props: { label: string; testID?: string; disabled: boolean; children: (dismiss: () => void) => JSX.Element }) {
  const shown = signal<boolean | undefined>(undefined);
  const nativeOpen = signal(false);
  const touch = platform.idiom === "phone" || platform.idiom === "pad";
  let timeout: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timeout));
  const dismiss = () => {
    shown.set(false);
    nativeOpen.set(false);
    clearTimeout(timeout);
  };
  const armClose = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => shown.set(undefined), 1600);
  };
  effect(() => {
    if (!props.disabled && (shown() === true || nativeOpen())) return keymap.bind("escape", dismiss, { when: "always" });
  });
  return (
    <View
      class="self-start shrink-0"
      onFocusIn={() => { if (!props.disabled && inputModality() !== "pointer") shown.set(true); }}
      onFocusOut={() => shown.set(undefined)}
      onMouseEnter={() => { if (shown() === false) shown.set(undefined); }}
      delayLongPress={600}
      onLongPress={touch && !props.disabled ? () => {
        shown.set(true);
        armClose();
      } : undefined}
      onPressUp={touch && !props.disabled ? () => { if (shown() === true) armClose(); } : undefined}
      tooltip={
        <TooltipContent testID={props.testID} sideOffset={6} open={shown()} disabled={props.disabled} onOpenChange={nativeOpen.set}>
          <Text>{props.label}</Text>
        </TooltipContent>
      }
    >
      {props.children(dismiss)}
    </View>
  );
}

export function MachineUpdateAction(props: MachineProps & {
  variant: "row" | "named" | "icon";
  onMachineChange?: (machine: Machine) => void;
  requestUpdate?: MachineUpdateRequest;
}) {
  const phase = () => props.updateState?.run?.phase;
  const running = computed(() => phase() === "installing" || phase() === "restarting");
  const canUpdate = computed(() => props.updateState?.support === "remote" && !running() && phase() !== "queued" && props.updateState.check?.kind === "available");
  const label = () => props.variant === "named" ? t("machineUpdate.actionNamed", { machine: props.machine.name }) : t("machineUpdate.action");
  const tooltip = () => {
    const machine = props.machine.name;
    if (running()) return t(phase() === "restarting" ? "machineUpdate.status.restarting" : "machineUpdate.status.installing", { machine });
    const check = props.updateState?.check;
    return check?.kind === "available" ? t("machineUpdate.tooltip", { machine, current: check.current, latest: check.latest }) : label();
  };
  const press = () => {
    if (canUpdate()) props.requestUpdate?.(props.machine, props.onMachineChange);
  };
  const glyph = () => {
    const size = props.variant === "row" ? "size-3.5" : "size-4";
    return running() ? <Spinner class={size} /> : <Icon name="download" class={size} />;
  };
  const namedButton = (onPress: () => void) => (
    <Button
      testID={props.testID}
      size={props.variant === "row" ? "xs" : "sm"}
      variant={props.variant === "row" ? "outline" : "default"}
      class={cx(props.variant === "row" ? "px-1.5" : "px-2", props.className)}
      disabled={running()}
      accessibilityLabel={label()}
      onPress={onPress}
    >
      {glyph()}
      <Text>{label()}</Text>
    </Button>
  );
  return () => {
    if (!canUpdate() && !running()) return null;
    if (props.variant === "row") return namedButton(press);
    return (
      <UpdateHint label={tooltip()} testID={partID(props.testID, "tooltip")} disabled={running()}>
        {(dismiss) => {
          const onPress = () => { dismiss(); press(); };
          return props.variant === "icon" ? (
            <View
              testID={props.testID}
              role="button"
              class={cx("size-8 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground", props.className)}
              disabled={running()}
              accessibilityLabel={tooltip()}
              onPress={onPress}
            >
              {glyph()}
            </View>
          ) : namedButton(onPress);
        }}
      </UpdateHint>
    );
  };
}

function partID(id: string | undefined, part: string) {
  return id === undefined ? undefined : `${id}-${part}`;
}

export function MachineUpdateCall(props: {
  machineId: string;
  machines?: readonly Machine[] | null;
  updateState?: MachineUpdateState;
  requestUpdate?: MachineUpdateRequest;
  testID?: string;
}) {
  return () => {
    const machine = props.machines?.find((entry) => entry.id === props.machineId && entry.linked);
    if (!machine) return null;
    return (
      <>
        <MachineUpdateAction testID={partID(props.testID, "action")} machine={machine} variant="named" updateState={props.updateState} requestUpdate={props.requestUpdate} />
        <MachineUpdateStatus testID={partID(props.testID, "status")} machine={machine} progressOnly className="basis-full text-center" updateState={props.updateState} />
      </>
    );
  };
}

export function MachineUpdateConfirmDialog(props: {
  pending?: MachineUpdatePending | null;
  onClose?: () => void;
  testID?: string;
}) {
  const close = () => props.onClose?.();
  const title = () => {
    const pending = props.pending;
    return pending ? t("machineUpdate.confirm.title", { machine: pending.name }) : "";
  };
  const description = () => {
    const pending = props.pending;
    if (!pending) return "";
    return pending.busy === 1
      ? t("machineUpdate.confirm.busyOne", { machine: pending.name })
      : t("machineUpdate.confirm.busyMany", { machine: pending.name, count: pending.busy });
  };
  return (
    <Dialog open={props.pending != null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent testID={props.testID} class="max-w-md" role="dialog">
        <DialogHeader>
          <DialogTitle>{title()}</DialogTitle>
          <DialogDescription>{description()}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button testID={partID(props.testID, "cancel")} size="sm" variant="outline" autoFocus onPress={close} label={t("dialog.common.actions.cancel")} />
          <Button
            testID={partID(props.testID, "accept")}
            size="sm"
            onPress={() => {
              const pending = props.pending;
              if (!pending) return;
              pending.start();
              close();
            }}
            label={t("machineUpdate.confirm.action")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

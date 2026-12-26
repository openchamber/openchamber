import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Dialog } from "nsh/base";

import { formatCanaryBuild, parseCanaryVersion } from "@/lib/updateChannel";
import { Button } from "../button";
import { DIALOG_BACKDROP, dialogRoot, NESTED_DIALOG_BACKDROP } from "../dialog/dialog";
import { FLOATING_CAST_SHADOW, SurfaceEdges } from "../elevation";
import { FOCUS_FILL } from "../focus";
import { Icon } from "../icon";
import { createSizeTransition } from "../motion/size-transition";
import type { IconName } from "../icon";
import { rowTooltip } from "../row-tooltip";
import { Spinner } from "../spinner";
import { updateProgressPercent } from "../update-progress";
import type { UpdateProgress } from "../update-progress";
import { UpdateNotes } from "./notes";
import { WINDOW_CORNERS, WINDOW_RADIUS } from "../window-corners";

export type UpdateMessage = (key: string, values?: Record<string, string | number>) => string;
export type UpdateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  t: UpdateMessage;
  locale?: string;
  info?: {
    version?: string;
    currentVersion?: string;
    body?: string;
    releaseUrl?: string;
    downloadUrl?: string;
    updateCommand?: string;
    packageManager?: string;
    installBlocked?: "service-manager" | "manual-install" | "desktop-host" | "opencode-version";
    requiredOpenCodeVersion?: string;
    openCodeVersion?: string;
  } | null;
  runtimeType?: "desktop" | "web" | "mobile" | "vscode" | null;
  downloading?: boolean;
  downloaded?: boolean;
  installing?: boolean;
  progress?: UpdateProgress | null;
  error?: string | null;
  idlePhase?: "idle" | "waiting" | "counting" | "installing";
  idleReason?: string | null;
  idleRemainingMs?: number;
  webState?: "idle" | "updating" | "restarting" | "reconnecting" | "error" | "failed";
  unwritableDirectory?: string;
  stillRunningVersion?: string;
  onDownload: () => void;
  onRestart: () => void;
  onInstallWhenIdle?: () => Promise<boolean>;
  onCancelIdleInstall?: () => void;
  onWebUpdate?: () => void;
  onOpenExternal?: (url: string) => void;
  onCopyCommand?: (command: string) => Promise<boolean>;
};

const RELEASES = "https://github.com/openchamber/openchamber/releases";

export function UpdateDialog(props: UpdateDialogProps) {
  const t = (key: string, values?: Record<string, string | number>) => props.t(`updateDialog.${key}`, values);
  const isWeb = () => props.runtimeType === "web";
  const isMobile = () => props.runtimeType === "mobile";
  const isDesktop = () => props.runtimeType === undefined || props.runtimeType === "desktop";
  const usesDownload = () => !isWeb() && !isMobile();
  const updating = () => isWeb() && (props.webState === "updating" || props.webState === "restarting" || props.webState === "reconnecting");
  const idleQueued = () => isDesktop() && (props.idlePhase === "waiting" || props.idlePhase === "counting");
  const blocked = () => isWeb() ? props.info?.installBlocked : undefined;
  const percentage = () => updateProgressPercent(props.progress);
  let progressFill: ViewRef | null = null;
  createSizeTransition({ size: percentage, view: () => progressFill, duration: 300 });
  const bothCanary = () => Boolean(parseCanaryVersion(props.info?.version) && parseCanaryVersion(props.info?.currentVersion));
  function versionLabel(version: string, beside?: string) {
    const canary = parseCanaryVersion(version);
    if (!canary) return version;
    const date = formatCanaryBuild(canary, props.locale ?? "en", parseCanaryVersion(beside));
    return t(bothCanary() ? "canary.build" : "canary.version", { version: canary.release, date });
  }
  const releaseUrl = () => props.info?.version
    ? props.info.releaseUrl || `${RELEASES}/tag/${parseCanaryVersion(props.info.version) ? "canary" : `v${props.info.version}`}`
    : RELEASES;
  const command = () => props.unwritableDirectory ? "sudo openchamber update" : (props.info?.updateCommand || "openchamber update");
  const showCommand = () => isWeb() && (props.webState === "error" || props.webState === "failed")
    && props.info?.packageManager !== "electron" && blocked() !== "manual-install";
  const error = () => {
    if (props.unwritableDirectory) return t("error.npmPermissionDenied", { directory: props.unwritableDirectory });
    if (props.error) return props.error;
    if (props.webState === "failed" && props.stillRunningVersion !== undefined) {
      return t("error.installFailed", { version: versionLabel(props.stillRunningVersion, props.info?.version) });
    }
    return !idleQueued() && props.idleReason === "install-failed" ? t("idle.reason.install-failed") : null;
  };
  const idleStatus = () => {
    if (props.idlePhase !== "counting") return t("idle.waiting");
    const seconds = Math.max(0, Math.ceil((props.idleRemainingMs ?? 0) / 1000));
    return t(seconds === 1 ? "idle.countingOne" : "idle.counting", { seconds });
  };
  const title = () => t(updating() && props.webState !== "updating" ? "header.updating" : "header.updateAvailable");
  const closeLabel = () => props.t("dialog.common.actions.close");
  const pendingIdle = signal(false);
  const copied = signal(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  effect(() => {
    if (!props.open) copied.set(false);
    return () => {
      generation++;
      clearTimeout(copyTimer);
    };
  });

  async function queueIdle() {
    if (pendingIdle() || !props.onInstallWhenIdle) return;
    const request = generation;
    pendingIdle.set(true);
    try {
      const queued = await Promise.resolve().then(props.onInstallWhenIdle).catch(() => false);
      if (queued && request === generation && props.open) props.onOpenChange(false);
    } finally {
      pendingIdle.set(false);
    }
  }

  async function copy() {
    const request = generation;
    try {
      if (!(await props.onCopyCommand?.(command())) || request !== generation) return;
      clearTimeout(copyTimer);
      copied.set(true);
      copyTimer = setTimeout(() => copied.set(false), 2000);
    } catch {
      copied.set(false);
    }
  }

  return (
    <UpdatePanel
      open={props.open}
      label={title()}
      dismissible={!updating()}
      onOpenChange={props.onOpenChange}
    >
      <View testID="update-header" class="mb-1 flex-row flex-wrap items-center pe-8">
        <View class="flex-row items-center gap-2.5">
          <Icon name="download-cloud" class="size-5 text-primary-base" />
          <Text role="header" class="text-lg font-semibold">{title()}</Text>
        </View>
        <View class="ms-3 min-w-0 flex-row flex-wrap items-center gap-2">
          {bothCanary() ? <Text class="font-mono text-sm text-muted-foreground">{t("canary.pair")}</Text> : null}
          {props.info?.currentVersion ? <Text class="font-mono text-sm text-muted-foreground">{versionLabel(props.info.currentVersion, props.info.version)}</Text> : null}
          {props.info?.currentVersion && props.info.version ? <Text class="font-mono text-sm text-muted-foreground/50">{"→"}</Text> : null}
          {props.info?.version ? <Text class="font-mono text-sm font-medium text-primary-base">{versionLabel(props.info.version, props.info.currentVersion)}</Text> : null}
        </View>
      </View>
      <View
        testID="update-close"
        role="button"
        accessibilityLabel={closeLabel()}
        disabled={updating()}
        onPress={() => props.onOpenChange(false)}
        class={`absolute top-2.5 end-2.5 size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground ${FOCUS_FILL}`}
      >
        <Icon name="close" />
      </View>
      <View testID="update-body">
        {updating() ? (
          <View class="gap-2 rounded-lg border border-border bg-surface-elevated/30 p-5">
            <View class="flex-row items-center gap-3">
              <Spinner class="size-5 text-primary-base" />
              <Text class={LABEL}>{t(props.webState === "restarting" ? "status.serverRestarting" : props.webState === "reconnecting" ? "status.waitingForServer" : "status.installingUpdate")}</Text>
            </View>
            <Text class="text-xs text-muted-foreground">{t("status.autoReloadHint")}</Text>
          </View>
        ) : props.info?.body?.trim() ? (
          <UpdateNotes body={props.info.body} t={props.t} locale={props.locale} onLink={props.onOpenExternal} />
        ) : null}
        {showCommand() ? (
          <View class="mt-4 gap-2">
            <View class="flex-row items-center gap-2 text-muted-foreground">
              <Icon name="terminal" />
              <Text class={`${META} min-w-0 shrink`}>{t(props.unwritableDirectory ? "fallback.runAsRoot" : "fallback.updateViaTerminal")}</Text>
            </View>
            <View testID="update-command" class="flex-row items-center gap-2 rounded-md border border-border bg-surface-elevated/50 p-1 ps-3">
              <Scroll horizontal class="min-w-0 flex-1">
                <Text class="whitespace-nowrap font-mono text-sm">{command()}</Text>
              </Scroll>
              <View
                testID="update-copy"
                role="button"
                accessibilityLabel={t(copied() ? "actions.copied" : "actions.copyCommand")}
                tooltip={rowTooltip(t(copied() ? "actions.copied" : "actions.copyCommand"))}
                onPress={() => void copy()}
                class={`size-8 shrink-0 items-center justify-center rounded transition-colors hover:bg-interactive-hover ${FOCUS_FILL} ${copied() ? "text-status-success" : "text-muted-foreground hover:text-foreground"}`}
              >
                <Icon name={copied() ? "check" : "clipboard"} />
              </View>
            </View>
          </View>
        ) : null}
        {usesDownload() && props.downloading ? (
          <View class="mt-4 gap-2" role="progressbar" accessibilityLabel={t("status.downloadingPayload")} accessibilityValue={{ min: 0, max: 100, now: percentage() }}>
            <View class="flex-row justify-between">
              <Text class="text-sm text-muted-foreground">{t("status.downloadingPayload")}</Text>
              <Text class="font-mono text-sm">{`${percentage()}%`}</Text>
            </View>
            <View class="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
              <View ref={(node) => { progressFill = node; }} testID="update-progress-fill" class="h-full bg-primary-base" style={{ width: `${percentage()}%` }} />
            </View>
          </View>
        ) : null}
        {blocked() === "desktop-host" ? <Text class={`mt-4 ${META} text-muted-foreground`}>{t("desktopHostInstall", { version: props.info?.version ?? "" })}</Text> : null}
        {blocked() === "opencode-version" ? (
          <Text class={`mt-4 ${META} text-status-warning`}>{t("openCodeTooOld", {
            version: versionLabel(props.info?.version ?? "", props.info?.currentVersion),
            required: props.info?.requiredOpenCodeVersion ?? "",
            current: props.info?.openCodeVersion ?? "",
          })}</Text>
        ) : null}
        {error() ? <Text role="alert" class="mt-4 rounded-lg border border-status-error-border bg-status-error-background p-3 text-sm text-status-error">{error()}</Text> : null}
      </View>
      <View testID="update-footer" class="mt-4 flex-row items-center justify-between gap-4">
        <View testID="update-github" role="link" onPress={() => props.onOpenExternal?.(releaseUrl())}
          class={`shrink-0 flex-row items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground ${FOCUS_FILL}`}>
          <Icon name="external-link" />
          <Text>GitHub</Text>
        </View>
        <View class="min-w-0 flex-1 flex-row flex-wrap items-center justify-end gap-2">
          {usesDownload() && !props.downloaded && !props.downloading && !idleQueued() ? <UpdateAction testID="update-download" tone="primary" icon="download" label={t("actions.downloadUpdate")} onPress={props.onDownload} /> : null}
          {usesDownload() && props.downloading ? <UpdateAction tone="primary" busy label={t("status.downloading")} /> : null}
          {usesDownload() && props.downloaded && props.installing ? <UpdateAction tone="success" busy label={t("status.restarting")} /> : null}
          {idleQueued() && !props.installing ? (
            <View class="min-w-0 flex-row items-center justify-end gap-3">
              <Text class="min-w-0 shrink text-end text-sm text-muted-foreground">{idleStatus()}</Text>
              <UpdateAction testID="update-cancel-idle" tone="plain" label={t("actions.cancelIdleInstall")} onPress={props.onCancelIdleInstall} />
            </View>
          ) : null}
          {isDesktop() && props.downloaded && !props.installing && !idleQueued() && props.onInstallWhenIdle ? (
            <UpdateAction testID="update-install-idle" tone="plain" label={t("actions.installWhenIdle")} disabled={pendingIdle()} onPress={() => void queueIdle()} />
          ) : null}
          {usesDownload() && props.downloaded && !props.installing && !idleQueued() ? <UpdateAction testID="update-restart" tone="success" icon="restart" label={t("actions.restartToUpdate")} onPress={props.onRestart} /> : null}
          {isMobile() ? (
            <Button testID="update-mobile" accessibilityLabel={t("actions.openMobileUpdate")} onPress={() => props.onOpenExternal?.(props.info?.downloadUrl || releaseUrl())}>
              <><Icon name="external-link" /><Text>{t("actions.openMobileUpdate")}</Text></>
            </Button>
          ) : null}
          {isWeb() && props.webState === "failed" ? <UpdateAction tone="plain" label={closeLabel()} onPress={() => props.onOpenChange(false)} /> : null}
          {isWeb() && !updating() && props.webState !== "failed" && blocked() !== "desktop-host" ? (
            <UpdateAction testID="update-now" tone="primary" icon="download" disabled={blocked() === "opencode-version"} label={t("actions.updateNow")} onPress={props.onWebUpdate} />
          ) : null}
          {updating() ? <UpdateAction tone="primary" busy label={t("status.updating")} /> : null}
        </View>
      </View>
    </UpdatePanel>
  );
}

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const ACTION = {
  primary: "bg-primary-base text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50",
  success: "bg-status-success text-white transition-opacity hover:opacity-90",
  plain: "border border-border text-foreground transition-colors hover:bg-interactive-hover",
};
const BUSY = {
  primary: "bg-primary-base/50 text-primary-foreground",
  success: "bg-status-success/50 text-white",
  plain: "",
};

function UpdateAction(props: {
  tone: keyof typeof ACTION;
  label: string;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      disabled={props.busy || props.disabled}
      onPress={props.onPress}
      class={`min-h-9 min-w-0 shrink flex-row items-center justify-center gap-2 rounded-md px-5 py-2 text-sm font-medium ${FOCUS_FILL} ${props.busy ? BUSY[props.tone] : ACTION[props.tone]}`}
    >
      {props.busy ? <Spinner /> : props.icon ? <Icon name={props.icon} /> : null}
      <Text class="min-w-0 shrink text-center">{props.label}</Text>
    </View>
  );
}

function UpdatePanel(props: {
  open: boolean;
  label: string;
  dismissible: boolean;
  onOpenChange: (open: boolean) => void;
  children?: JSX.Element;
}) {
  const root = dialogRoot(() => props.open, (open) => props.onOpenChange(open));
  let box: ViewRef | null = null;
  effect(() => {
    if (!props.open) return;
    const frame = requestAnimationFrame(() => box?.focus());
    return () => cancelAnimationFrame(frame);
  });
  effect(() => {
    if (!props.open || !props.dismissible) return;
    return keymap.bind({ escape: () => props.onOpenChange(false) }, { when: "always", forFocus: true, overFocused: true });
  });
  return (
    <Dialog
      testID="update-modal"
      open={props.open}
      accessibilityLabel={props.label}
      closeOnBackdropPress={props.dismissible}
      closeOnEscape={props.dismissible}
      closeOnSwipe={props.dismissible}
      onOpenChange={({ open }) => props.onOpenChange(open)}
      backdropClass={root.nested ? NESTED_DIALOG_BACKDROP : DIALOG_BACKDROP}
      backdropTestID="update-backdrop"
      class="h-full w-full items-center justify-center p-4"
      style={{ pointerEvents: "box-none" }}
    >
      <View
        ref={(node) => { box = node; }}
        testID="update-dialog"
        focusable
        class={`relative max-h-full w-full max-w-[896px] ${WINDOW_CORNERS} bg-background text-foreground antialiased ${FLOATING_CAST_SHADOW}`}
      >
        <SurfaceEdges radius={WINDOW_RADIUS} />
        <Scroll testID="update-scroll" class="min-h-0 shrink" contentClass="gap-4 p-5">
          {props.children}
        </Scroll>
      </View>
    </Dialog>
  );
}

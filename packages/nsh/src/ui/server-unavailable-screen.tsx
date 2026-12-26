import { Clipboard, effect, safeAreaInsets, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Dialog } from "nsh/base";
import type { ServerUnavailability } from "@/lib/serverAvailability";
import type { RuntimeAPIs } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DesktopHostSwitcherInline } from "./desktop-host-switcher-inline";
import { Icon } from "./icon";
import { AuthShell } from "./session-auth-gate";
import { Spinner } from "./spinner";
import { toast } from "./toast";

type RestartAction = "app" | "opencode";
type Busy = "restart" | "logs" | "retry";

export type ServerUnavailableScreenProps = {
  apis: { settings: Pick<RuntimeAPIs["settings"], "restartOpenCode"> };
  reprobe?: () => Promise<void>;
  warmOnly?: boolean;
  unavailable?: ServerUnavailability | null;
  checking?: boolean;
  warm?: boolean;
  restartAction?: RestartAction | null;
  remoteDesktop?: boolean;
  nativeMobile?: boolean;
  vsCode?: boolean;
  runRestart?: (kind: RestartAction) => Promise<void>;
  checkServerAvailability?: () => Promise<void>;
  buildDiagnosticLog?: () => Promise<string>;
  leaveForServerList?: () => Promise<void>;
  noticeHost?: (notice: JSX.Element) => JSX.Element;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function ServerUnavailableNotice(props: ServerUnavailableScreenProps) {
  const busy = signal<Busy | null>(null);
  const open = signal(false);
  const insets = safeAreaInsets();
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const warm = () => props.warm === true && Boolean(props.unavailable);
  const title = () => t(props.unavailable === "opencode" ? "connection.unavailable.opencode.title" : "connection.unavailable.server.title");
  const warmMessage = () => `${title()} · ${t("connection.unavailable.keepWriting")}`;
  const restart = () => props.restartAction === undefined ? props.vsCode || props.unavailable === "opencode" ? "opencode" : null : props.restartAction;
  effect(() => {
    if (!warm()) untracked(() => open.set(false));
  });

  const perform = async (kind: Busy, operation: () => Promise<void>) => {
    busy.set(kind);
    try {
      await operation();
    } finally {
      if (untracked(busy) === kind) busy.set(null);
    }
  };
  const runRestart = (kind: RestartAction) => perform("restart", async () => {
    if (kind === "opencode" && props.vsCode) await props.apis.settings.restartOpenCode?.();
    else await props.runRestart?.(kind);
    await props.checkServerAvailability?.();
  });
  const copyLogs = () => perform("logs", async () => {
    try {
      const log = await props.buildDiagnosticLog?.();
      if (log !== undefined && await Clipboard.writeText(log) !== "failed") {
        toast.success(t("connection.unavailable.logsCopied"));
        return;
      }
    } catch {
      toast.error(t("connection.unavailable.logsCopyFailed"));
      return;
    }
    toast.error(t("connection.unavailable.logsCopyFailed"));
  });
  const retry = () => warm() ? perform("retry", async () => {
    await props.reprobe?.();
    await props.checkServerAvailability?.();
  }) : props.checkServerAvailability?.();
  const actions = () => {
    const compact = warm();
    const kind = restart();
    const status = busy();
    const size = compact ? "sm" : undefined;
    const restartLabel = t(kind === "app" ? "connection.unavailable.restartApp" : "connection.unavailable.restartOpenCode");
    return (
      <View class={compact ? "flex-row flex-wrap items-center gap-2 pb-2" : "w-full gap-2"}>
        {kind ? (
          <Button testID={part("restart")} size={size} accessibilityLabel={restartLabel} disabled={status !== null} onPress={() => void runRestart(kind)}>
            {status === "restart" ? <Spinner class="size-4" /> : null}<Text>{restartLabel}</Text>
          </Button>
        ) : null}
        <Button testID={part("retry")} size={size} variant={compact || kind ? "outline" : "default"} accessibilityLabel={t("connection.unavailable.checkAgain")} disabled={compact ? status !== null || (props.checking === true && !props.reprobe) : props.checking === true || status === "restart"} onPress={() => void retry()}>
          {props.checking || status === "retry" ? <Spinner class="size-4" /> : null}<Text>{t("connection.unavailable.checkAgain")}</Text>
        </Button>
        {props.unavailable === "server" && props.nativeMobile ? (
          <Button testID={part("servers")} size={size} variant="outline" label={t("mobile.connect.cancelPassword")} onPress={() => void props.leaveForServerList?.()} />
        ) : null}
        <Button testID={part("logs")} size={size} variant="ghost" label={t("connection.unavailable.copyLogs")} disabled={compact ? status !== null : status === "logs"} onPress={() => void copyLogs()} />
        {compact && props.remoteDesktop ? <DesktopHostSwitcherInline /> : null}
      </View>
    );
  };

  return () => {
    if (!props.unavailable || (props.warmOnly && !warm())) return null;
    if (warm()) {
      const notice = (
        <View testID={part("notice")} class={cx(META, "flex-row flex-wrap items-baseline gap-x-3 rounded-t-lg bg-background px-2 py-1 text-muted-foreground")}>
          <Text testID={part("status")} class="min-w-0 max-w-full shrink" accessibilityLiveRegion="polite" accessibilityLabel={warmMessage()}>{warmMessage()}</Text>
          <View testID={part("options")} role="button" accessibilityLabel={t("connection.unavailable.options")} accessibilityState={{ expanded: open() }} class="flex-row items-center py-1 focus-visible:bg-interactive-hover" onPress={() => open.update((expanded) => !expanded)}>
            <Icon name="play" class={open() ? "me-1 size-3 rotate-90" : "me-1 size-3 rtl:-scale-x-100"} />
            <Text>{t("connection.unavailable.options")}</Text>
          </View>
          {open() ? <View class="basis-full">{actions()}</View> : null}
        </View>
      );
      return props.noticeHost ? props.noticeHost(notice) : (
        <View class="pointer-events-none absolute inset-x-0 z-30 items-center px-3" style={{ bottom: insets().bottom }}>
          <View class="pointer-events-auto max-w-full rounded-t-lg bg-background px-2">{notice}</View>
        </View>
      );
    }
    const description = props.unavailable === "opencode" ? t("connection.unavailable.opencode.description")
      : restart() === "app" ? t("connection.unavailable.server.localDescription")
      : t("connection.unavailable.server.remoteDescription");
    return (
      <Dialog testID={part("dialog")} role="alertdialog" accessibilityLabel={title()} accessibilityDescription={description} animation="none" autoFocus={false} closeOnEscape={false} closeOnBackdropPress={false} class="absolute inset-0 bg-background">
        <AuthShell>
          <View class="w-full max-w-xs items-center gap-6">
            <View class="items-center gap-2">
              <Text class="text-center text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{title()}</Text>
              <Text class={cx(META, "text-center text-muted-foreground")}>{description}</Text>
            </View>
            {actions()}
            {props.remoteDesktop ? <View class="w-full"><DesktopHostSwitcherInline /></View> : null}
          </View>
        </AuthShell>
      </Dialog>
    );
  };
}

export function ServerUnavailableScreen(props: ServerUnavailableScreenProps) {
  return <ServerUnavailableNotice {...props} />;
}

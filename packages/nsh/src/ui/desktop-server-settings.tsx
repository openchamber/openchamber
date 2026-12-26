import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { DesktopServerServiceStatus } from "@/lib/desktopServerService";

import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { waitingBlink } from "./clock";
import { FOCUS_FILL } from "./focus";
import { SettingsCheckboxRow, SettingsSection, SETTINGS_OPTION_STACK_CLASS } from "./settings-section";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";

export type DesktopServerService = {
  status: DesktopServerServiceStatus | null;
  loaded: boolean;
  refresh: () => Promise<void>;
};

export type DesktopServerSectionProps = {
  service: DesktopServerService;
  launchAtLogin: JSX.Element;
  onSetKeepServerRunning?: (enabled: boolean) => Promise<boolean>;
  onRestartServer?: () => Promise<boolean>;
  onQuitAndStopServer?: () => Promise<void>;
  testID?: string;
};

type ServerState = "loading" | "unavailable" | "restarting" | "running" | "notResponding";

const DOT_TONE = {
  loading: null,
  unavailable: null,
  running: "bg-status-success",
  restarting: "bg-status-info",
  notResponding: "bg-status-error",
} satisfies Record<ServerState, string | null>;

const unavailable = async () => false;

export function DesktopServerSection(props: DesktopServerSectionProps) {
  const busy = signal<"restart" | "keepWorking" | null>(null);
  const error = signal<string | null>(null);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const status = () => props.service.status;

  const state = (): ServerState => {
    if (busy() === "restart") return "restarting";
    if (!props.service.loaded) return "loading";
    const current = status();
    if (current === null) return "unavailable";
    return current.running && current.startedAt !== null ? "running" : "notResponding";
  };
  const dim = waitingBlink(() => state() === "restarting");

  const run = async (kind: "restart" | "keepWorking", action: () => Promise<boolean>, failure: string) => {
    if (busy()) return;
    busy.set(kind);
    error.set(null);
    try {
      if (!await action()) error.set(failure);
    } catch {
      error.set(failure);
    } finally {
      try {
        await props.service.refresh();
      } catch {
        error.set(failure);
      } finally {
        busy.set(null);
      }
    }
  };

  const since = () => {
    const startedAt = status()?.startedAt;
    return startedAt == null ? "" : new DateTimeFormat(currentIntlLocale(), { hour: "2-digit", minute: "2-digit" }).format(startedAt);
  };
  const statusText = () =>
    ({
      loading: " ",
      unavailable: t("settings.desktopServer.status.unavailable"),
      restarting: t("settings.desktopServer.status.restarting"),
      running: t("settings.desktopServer.status.running", { time: since() }),
      notResponding: t("settings.desktopServer.status.notResponding"),
    })[state()];
  const blocked = () =>
    status()?.blockedReason === "appimage"
      ? t("settings.openchamber.desktopNetwork.field.keepWorkingAppImage")
      : status()?.blockedReason === "policy"
        ? t("settings.openchamber.desktopNetwork.field.keepWorkingPolicy")
        : null;

  const description = () => {
    const tone = DOT_TONE[state()];
    return (
      <View testID={partID("status")} accessibilityLiveRegion="polite" class="flex-row items-center gap-1.5">
        {tone ? <View testID={partID("dot")} accessibilityElementsHidden class={`size-1.5 shrink-0 rounded-full ${tone} ${dim() ? "opacity-40" : ""}`} /> : null}
        <Text testID={partID("status-text")}>
          {statusText()}
          {state() === "restarting" ? <BusyDots /> : null}
        </Text>
      </View>
    );
  };

  return (
    <SettingsSection
      testID={props.testID}
      settingsItem="general.desktop-server"
      title={t("settings.layout.general.server.title")}
      info={t("settings.layout.general.server.info")}
      description={description()}
      contentClass="space-y-3"
    >
      <View class={SETTINGS_OPTION_STACK_CLASS}>
        {status()?.supported === false ? null : (
          <SettingsCheckboxRow
            testID={partID("keep-working")}
            settingsItem="sessions.desktop-keep-working"
            checked={status()?.keepRunning ?? false}
            onChange={(checked: boolean) =>
              void run(
                "keepWorking",
                () => (props.onSetKeepServerRunning ?? unavailable)(checked),
                t("settings.openchamber.desktopNetwork.error.keepWorkingSaveFailed"),
              )
            }
            disabled={status() === null || blocked() !== null} busy={busy() !== null}
            label={t("settings.openchamber.desktopNetwork.field.keepWorking")}
            info={t("settings.openchamber.desktopNetwork.field.keepWorkingDescription")}
            ariaLabel={t("settings.openchamber.desktopNetwork.field.keepWorkingAria")}
            description={blocked() ?? undefined}
          />
        )}
        {props.launchAtLogin}
      </View>
      <View class="flex-row flex-wrap items-center gap-2">
        <Button
          testID={partID("restart")}
          size="xs"
          variant="outline"
          class={`font-normal ${FOCUS_FILL}`}
          disabled={busy() !== null || state() !== "running"}
          onPress={() => void run("restart", props.onRestartServer ?? unavailable, t("settings.openchamber.desktopNetwork.error.restartServerFailed"))}
        >
          <Text>{t("settings.desktopServer.actions.restartServer")}</Text>
        </Button>
        <Button testID={partID("quit")} size="xs" variant="outline" class={`font-normal ${FOCUS_FILL}`} onPress={() => void props.onQuitAndStopServer?.()}>
          <Text>{t("settings.openchamber.desktopNetwork.actions.quitAndStopServer")}</Text>
        </Button>
      </View>
      {error() ? (
        <Text testID={partID("error")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
          {error() ?? ""}
        </Text>
      ) : null}
    </SettingsSection>
  );
}

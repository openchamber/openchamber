import { effect, signal, Text, View } from "nsh";

import { getRuntimeKey } from "@/lib/runtime-switch";
import { resetSpaceCreationRequests } from "@/lib/spaces/space-creation-requests";
import type { readSpacesSwitch, SpaceEntry, SpaceFailure, SpaceIdleStop, SpacesSwitchChange } from "@/lib/spaces/spaces-api";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { NumberInput } from "./number-input/number-input";
import { SettingsCheckboxRow, SettingsFieldRow, SettingsInset, SettingsSection, SETTINGS_ICON_BUTTON_CLASS, SETTINGS_NUMBER_INPUT_CLASS, SETTINGS_OPTION_STACK_CLASS } from "./settings-section";
import { liveProps } from "./live-props";
import { SpacePlacesSettings } from "./space-places-settings";
import type { SpacePlacesSettingsProps } from "./space-places-settings";
import { SpaceRowHost } from "./space-row-host";
import { Tooltip } from "./tooltip";

type TurnOffNotice = { kind: "stops"; count: number } | { kind: "unknown" };
type SaveState = "saving" | "saved" | "error";
type IdleProps = {
  readSpaceIdleStop?: (signal: AbortSignal) => Promise<SpaceIdleStop>;
  setSpaceIdleStop?: (setting: SpaceIdleStop) => Promise<SpaceIdleStop>;
  reportSettingsSaveState?: (state: SaveState) => void;
  isMobile?: boolean;
  testID?: string;
};

export type IsolatedSpacesSettingsProps = IdleProps & {
  enabled?: boolean;
  setIsolatedSpacesEnabled?: (enabled: boolean) => void;
  readSpacesSwitch?: typeof readSpacesSwitch;
  setSpacesSwitch?: (enabled: boolean) => Promise<SpacesSwitchChange>;
  formatSpaceFailure?: (failure: SpaceFailure) => string;
  formatSwitchError?: (error: Error) => string;
  spacesWithoutProject?: readonly SpaceEntry[];
  refreshSpacesJourney?: () => Promise<void>;
  forgetForSwitchOff?: () => void;
  resetSpaceModelAccess?: () => void;
  places?: SpacePlacesSettingsProps;
};

const defaultIdleHours = 4;
const minIdleHours = 1;
const maxIdleHours = 168;
const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const warning = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning";
const errorClass = "ps-6 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error";

function SpaceIdleStopSettings(props: IdleProps) {
  const setting = signal<SpaceIdleStop | null>(null);
  const loadFailed = signal(false);
  let latest = 0;

  effect(() => {
    const read = props.readSpaceIdleStop;
    if (!read) return;
    const controller = new AbortController();
    const runtime = getRuntimeKey();
    const turn = latest;
    loadFailed.set(false);
    void read(controller.signal).then((value) => {
      if (!controller.signal.aborted && getRuntimeKey() === runtime && latest === turn) setting.set(value);
    }, () => {
      if (!controller.signal.aborted && getRuntimeKey() === runtime) loadFailed.set(true);
    });
    return () => controller.abort();
  });

  const change = async (next: SpaceIdleStop) => {
    const write = props.setSpaceIdleStop;
    if (!write) return;
    const runtime = getRuntimeKey();
    const previous = setting();
    const turn = ++latest;
    setting.set(next);
    props.reportSettingsSaveState?.("saving");
    try {
      const kept = await write(next);
      if (getRuntimeKey() !== runtime || turn !== latest) return;
      setting.set(kept);
      props.reportSettingsSaveState?.("saved");
    } catch {
      if (getRuntimeKey() !== runtime || turn !== latest) return;
      setting.set(previous);
      props.reportSettingsSaveState?.("error");
    }
  };
  const changeHours = (hours: number) => {
    const current = setting();
    if (current) void change({ ...current, hours });
  };

  return () => {
    if (loadFailed()) return <Text testID={part(props.testID, "idle-error")} class={errorClass}>{t("settings.openchamber.spaces.idleStop.loadFailed")}</Text>;
    const current = setting();
    if (!current) return null;
    return (
      <>
        <SettingsCheckboxRow testID={part(props.testID, "idle-toggle")} settingsItem="general.isolated-spaces-idle-stop" checked={current.enabled}
          label={t("settings.openchamber.spaces.idleStop.enabled")} ariaLabel={t("settings.openchamber.spaces.idleStop.enabledAria")}
          info={t("settings.openchamber.spaces.idleStop.enabledInfo")} onChange={(enabled: boolean) => void change({ ...current, enabled })} />
        {current.enabled ? (
          <SettingsInset class="gap-0">
            <SettingsFieldRow label={t("settings.openchamber.spaces.idleStop.after")}>
              <NumberInput testID={part(props.testID, "hours")} value={current.hours} onValueChange={changeHours}
                min={minIdleHours} max={maxIdleHours} step={1} deferExternalValueWhileFocused mobile={props.isMobile}
                label={t("settings.openchamber.spaces.idleStop.afterAria")} inputClass={`${SETTINGS_NUMBER_INPUT_CLASS} tabular-nums`} />
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.openchamber.spaces.idleStop.hours")}</Text>
              <Tooltip content={<Text>{t("settings.common.actions.reset")}</Text>}>
                <Button testID={part(props.testID, "reset")} size="sm" variant="ghost" onPress={() => changeHours(defaultIdleHours)}
                  disabled={current.hours === defaultIdleHours} class={SETTINGS_ICON_BUTTON_CLASS} accessibilityLabel={t("settings.openchamber.spaces.idleStop.resetAria")}>
                  <Icon name="restart" class="size-4" />
                </Button>
              </Tooltip>
            </SettingsFieldRow>
          </SettingsInset>
        ) : null}
      </>
    );
  };
}

export function IsolatedSpacesSettings(props: IsolatedSpacesSettingsProps) {
  const storedEnabled = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const busy = signal(false);
  const notice = signal<TurnOffNotice | null>(null);
  const outcome = signal<SpacesSwitchChange | null>(null);
  const error = signal<string | null>(null);
  let switchTurn = 0;
  const enabled = () => props.enabled ?? storedEnabled();
  const setEnabled = (next: boolean) => (props.setIsolatedSpacesEnabled ?? useUIStore.getState().setIsolatedSpacesEnabled)(next);

  effect(() => {
    const read = props.readSpacesSwitch;
    if (!read) return;
    const controller = new AbortController();
    const runtime = getRuntimeKey();
    const turn = switchTurn;
    void read(controller.signal).then((state) => {
      if (!controller.signal.aborted && runtime === getRuntimeKey() && turn === switchTurn) setEnabled(state.enabled);
    }, () => undefined);
    return () => controller.abort();
  });

  const describeFailure = (failure: SpaceFailure) => props.formatSpaceFailure?.(failure) ?? t("spaces.failure.unexpected", { message: failure.message || failure.code });
  const commit = async (next: boolean) => {
    if (busy()) return;
    const runtime = getRuntimeKey();
    busy.set(true);
    error.set(null);
    notice.set(null);
    props.reportSettingsSaveState?.("saving");
    try {
      const answer = await props.setSpacesSwitch?.(next);
      if (runtime !== getRuntimeKey()) return;
      if (!answer) throw new Error(t("settings.openchamber.spaces.turnOff.unknown"));
      setEnabled(answer.enabled);
      outcome.set(answer.stillRunning.length > 0 ? answer : null);
      props.reportSettingsSaveState?.("saved");
      if (answer.enabled) {
        void props.refreshSpacesJourney?.().catch(() => undefined);
      } else {
        props.forgetForSwitchOff?.();
        props.resetSpaceModelAccess?.();
        resetSpaceCreationRequests();
      }
    } catch (failure) {
      if (runtime !== getRuntimeKey()) return;
      const message = failure instanceof Error ? failure : new Error(String(failure));
      props.reportSettingsSaveState?.("error");
      error.set(t("settings.openchamber.spaces.switchFailed", {
        reason: props.formatSwitchError?.(message) ?? describeFailure({ code: "space_request_failed", message: message.message }),
      }));
    } finally {
      busy.set(false);
    }
  };
  const change = async (next: boolean) => {
    if (busy() || notice()) return;
    switchTurn += 1;
    outcome.set(null);
    if (next) {
      await commit(true);
      return;
    }
    const runtime = getRuntimeKey();
    busy.set(true);
    const state = await props.readSpacesSwitch?.().catch(() => null);
    busy.set(false);
    if (runtime !== getRuntimeKey()) return;
    if (!state || (state.enabled && state.spaces === null)) {
      notice.set({ kind: "unknown" });
      return;
    }
    const running = state.enabled ? state.spaces?.filter((space) => space.state === "running").length ?? 0 : 0;
    if (running > 0) notice.set({ kind: "stops", count: running });
    else await commit(false);
  };
  const noticeText = () => {
    const current = notice();
    if (!current) return "";
    if (current.kind === "unknown") return t("settings.openchamber.spaces.turnOff.unknown");
    return current.count === 1 ? t("settings.openchamber.spaces.turnOff.stopsSingle")
      : t("settings.openchamber.spaces.turnOff.stopsPlural", { count: current.count });
  };
  const unfiled = () => props.spacesWithoutProject?.filter((entry) => entry.state !== "missing") ?? [];

  return (
    <>
      <SettingsSection testID={part(props.testID, "controls")}>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow testID={part(props.testID, "enabled")} settingsItem="general.isolated-spaces" checked={enabled()} disabled={busy() || notice() !== null}
            onChange={(next: boolean) => void change(next)} label={t("settings.openchamber.spaces.field.enabled")} ariaLabel={t("settings.openchamber.spaces.field.enabledAria")}
            description={enabled() ? undefined : t("settings.openchamber.spaces.field.enabledInfo")} info={enabled() ? t("settings.openchamber.spaces.field.enabledInfo") : undefined} />
          {notice() ? (
            <View testID={part(props.testID, "notice")} class="gap-2 ps-6" accessibilityLiveRegion="assertive">
              <Text class={warning}>{noticeText()}</Text>
              <View class="flex-row gap-2">
                <Button testID={part(props.testID, "cancel")} size="sm" variant="outline" disabled={busy()} onPress={() => notice.set(null)} label={t("settings.openchamber.spaces.turnOff.cancel")} />
                <Button testID={part(props.testID, "confirm")} size="sm" disabled={busy()} onPress={() => void commit(false)} label={t("settings.openchamber.spaces.turnOff.confirm")} />
              </View>
            </View>
          ) : null}
          {outcome()?.stillRunning.map((space) => <Text testID={part(props.testID, `still-running-${space.id}`)} class={`ps-6 ${warning}`}>{t("settings.openchamber.spaces.turnOff.stillRunning", { name: space.name, reason: describeFailure(space) })}</Text>)}
          {error() ? <Text testID={part(props.testID, "switch-error")} class={errorClass}>{error()}</Text> : null}
          {enabled() ? <SpaceIdleStopSettings testID={props.testID} readSpaceIdleStop={props.readSpaceIdleStop} setSpaceIdleStop={props.setSpaceIdleStop} reportSettingsSaveState={props.reportSettingsSaveState} isMobile={props.isMobile ?? isMobile()} /> : null}
        </View>
      </SettingsSection>
      {enabled() ? (
        <SettingsSection testID={part(props.testID, "places")} title={t("settings.openchamber.spaces.places.title")}><SpacePlacesSettings {...liveProps(() => props.places ?? {})} /></SettingsSection>
      ) : null}
      <If when={enabled() && unfiled().length > 0}>
        <SettingsSection testID={part(props.testID, "without-project")} title={t("settings.openchamber.spaces.withoutProject.title")}>
          <View class="gap-1">
            <Each of={unfiled()} key={(entry) => entry.id}>
              {(entry) => <SpaceRowHost entry={entry()} actions={(props.isMobile ?? isMobile()) ? "sheet" : "menu"} showFolder describe={props.places?.failureText} />}
            </Each>
          </View>
        </SettingsSection>
      </If>
    </>
  );
}

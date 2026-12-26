import { cleanup, signal } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { Config } from "@/lib/opencode/model";
import { reportSettingsSaveState } from "@/lib/persistence";
import type { SessionWarmingMode, WARMING_DURATION_STEPS } from "@/stores/useSessionWarmingStore";

import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { t } from "../lib/i18n";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsChipGroup, SettingsFieldRow } from "./settings-section";

type WarmingStep = (typeof WARMING_DURATION_STEPS)[number];
type WarmingStatus = "loading" | "ready" | "unavailable";

export type WarmingConfig = Pick<Config, "warming">;

export type SessionWarmingModeFieldProps = {
  perSessionStatus?: WarmingStatus;
  perSessionEnabled?: boolean;
  perSessionMinutes?: number;
  onSetMode?: (mode: SessionWarmingMode) => Promise<void>;
  onSetMinutes?: (scope: "all" | "session", minutes: number) => Promise<void>;
  readConfig?: () => Promise<WarmingConfig>;
  held?: HeldAnswer<WarmingConfig>;
  testID?: string;
};

const OPENCODE_DEFAULT_MINUTES = 30;
const DURATION_STEPS = [30, 60, 120, 180] as const satisfies readonly WarmingStep[];
const DURATION = /^(\d+(?:\.\d+)?)\s*([a-z]+)$/i;
const UNIT_MINUTES = new Map([
  ...["ms", "millis", "millisecond", "milliseconds"].map((unit) => [unit, 1 / 60_000] as const),
  ...["s", "second", "seconds"].map((unit) => [unit, 1 / 60] as const),
  ...["m", "minute", "minutes"].map((unit) => [unit, 1] as const),
  ...["h", "hour", "hours"].map((unit) => [unit, 60] as const),
]);
const DURATION_KEYS = {
  30: "settings.openchamber.defaults.sessionWarming.duration.30",
  60: "settings.openchamber.defaults.sessionWarming.duration.60",
  120: "settings.openchamber.defaults.sessionWarming.duration.120",
  180: "settings.openchamber.defaults.sessionWarming.duration.180",
} as const satisfies Record<WarmingStep, string>;

const readGlobalMinutes = (warming: Config["warming"]): number | null => {
  if (!warming) return null;
  if (warming === true || !warming.duration) return OPENCODE_DEFAULT_MINUTES;
  const match = DURATION.exec(warming.duration.trim());
  const unit = match ? UNIT_MINUTES.get(match[2].toLowerCase()) : undefined;
  return match && unit ? Math.round(Number(match[1]) * unit) : null;
};

type GlobalWarming = { on: boolean; minutes: number | null };

export function SessionWarmingModeField(props: SessionWarmingModeFieldProps) {
  const global = signal<GlobalWarming | null>(null);
  const pendingMode = signal<SessionWarmingMode | null>(null);
  const pendingMinutes = signal<number | null>(null);
  let latestWrite = 0;
  cleanup((props.held ?? heldAnswer<WarmingConfig>()).follow(
    async () => ({ warming: (await (props.readConfig?.() ?? opencodeClient.getConfig(null))).warming }),
    ({ warming }) => { if (latestWrite === 0) global.set({ on: Boolean(warming), minutes: readGlobalMinutes(warming) }); },
    () => console.warn("[session-warming] failed to read config"),
  ));

  const status = () => props.perSessionStatus ?? "ready";
  const mode = (): SessionWarmingMode | null => {
    const pending = pendingMode();
    if (pending) return pending;
    const current = global();
    if (current === null || status() === "loading") return null;
    return current.on ? "all" : props.perSessionEnabled ? "session" : "off";
  };
  const minutes = () => pendingMinutes() ?? (mode() === "all" ? global()?.minutes ?? null : props.perSessionMinutes ?? 60);

  const save = async (write: () => Promise<void>, settle: (latest: boolean) => void) => {
    const id = ++latestWrite;
    reportSettingsSaveState("saving");
    try {
      await write();
      reportSettingsSaveState("saved");
    } catch (error) {
      console.warn("[session-warming] failed to save", error);
      reportSettingsSaveState("error");
    } finally {
      settle(id === latestWrite);
    }
  };

  const handleModeChange = (next: SessionWarmingMode) => {
    pendingMode.set(next);
    void save(async () => {
      await props.onSetMode?.(next);
      opencodeClient.clearConfigCache();
      global.set({ on: next === "all", minutes: global()?.minutes ?? OPENCODE_DEFAULT_MINUTES });
    }, (latest) => {
      if (latest) pendingMode.set(null);
    });
  };

  const handleMinutesChange = (next: number) => {
    const scope = mode();
    if (scope !== "all" && scope !== "session") return;
    pendingMinutes.set(next);
    void save(async () => {
      await props.onSetMinutes?.(scope, next);
      if (scope === "all") {
        opencodeClient.clearConfigCache();
        global.set({ on: true, minutes: next });
      }
    }, (latest) => {
      if (latest) pendingMinutes.set(null);
    });
  };

  const step = () => DURATION_STEPS.find((candidate) => candidate === minutes());
  const durationDisabled = () => mode() === null || mode() === "off" || status() === "unavailable";
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  return (
    <SettingsFieldRow
      settingsItem="sessions.warming"
      label={t("settings.openchamber.defaults.field.sessionWarming")}
      info={t("settings.openchamber.defaults.sessionWarming.info")}
    >
      <SettingsChipGroup
        class="min-w-0 shrink"
        accessibilityLabel={t("settings.openchamber.defaults.sessionWarming.aria")}
        value={mode() ?? "off"}
        onChange={(next: SessionWarmingMode) => {
          const current = mode();
          if (current !== null && next !== current) handleModeChange(next);
        }}
        options={[
          { value: "off", label: t("settings.openchamber.defaults.sessionWarming.off"), disabled: mode() === null, testID: part("off") },
          { value: "all", label: t("settings.openchamber.defaults.sessionWarming.all"), disabled: mode() === null, testID: part("all") },
          {
            value: "session",
            label: t("settings.openchamber.defaults.sessionWarming.session"),
            disabled: mode() === null || status() === "unavailable",
            testID: part("session"),
          },
        ]}
      />
      <Select
        testID={part("duration")}
        label={t("settings.openchamber.defaults.sessionWarming.durationAria")}
        placeholder={t("settings.openchamber.defaults.sessionWarming.duration")}
        value={step() === undefined ? null : String(step())}
        options={DURATION_STEPS.map((option) => ({ value: String(option), title: t(DURATION_KEYS[option]) }))}
        onValueChange={(next) => {
          const picked = Number(next);
          if (picked !== minutes()) handleMinutesChange(picked);
        }}
        disabled={durationDisabled()}
        triggerClass={`${SETTINGS_SELECT_ROW_TRIGGER_CLASS} min-w-0 shrink`}
      />
    </SettingsFieldRow>
  );
}

import { cleanup, signal, View } from "nsh";
import { opencodeClient } from "@/lib/opencode/client";
import type { Config } from "@/lib/opencode/model";
import { reportSettingsSaveState } from "@/lib/persistence";

import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsCheckboxRow, SettingsFieldRow, SettingsSection } from "./settings-section";

const OPENCODE_DEFAULT_KEEP_TOKENS = 15_000;
const BUFFER_PERCENT_STEPS = [5, 10, 20, 25, 30, 40, 50];
const KEEP_STEPS = [5_000, 10_000, 30_000, 50_000, 100_000];
const DEFAULT_OPTION = "default";

export type CompactionBuffer = string | number;

export type CompactionValues = { auto: boolean; buffer: CompactionBuffer | null; keepTokens: number | null; background: boolean };

export type CompactionChange = { [K in keyof CompactionValues]: { [P in K]: CompactionValues[K] } }[keyof CompactionValues];

const readsLegacyBackgroundFlag = (version: string | null | undefined): boolean => {
  const [major = Number.NaN, minor = Number.NaN, patch = Number.NaN] = (version ?? "").split(/[-+]/, 1)[0]?.split(".").map(Number) ?? [];
  if (![major, minor, patch].every(Number.isFinite)) return false;
  return major < 2 || (major === 2 && (minor < 3 || (minor === 3 && patch < 1)));
};

const legacyBackgroundFlag = (config: Config): boolean => {
  const flags: object = config.experimental ?? {};
  return "background_compaction" in flags && flags.background_compaction === true;
};

const readCompaction = (config: Config, readsLegacyFlag: boolean): CompactionValues => ({
  auto: config.compaction?.auto !== false,
  buffer: config.compaction?.buffer ?? null,
  keepTokens: config.compaction?.keep?.tokens ?? null,
  background: readsLegacyFlag ? legacyBackgroundFlag(config) : config.compaction?.background !== false,
});

const formatCompactNumber = (value: number) =>
  new NumberFormat(currentIntlLocale(), { notation: "compact", compactDisplay: "short", maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(value);

function TokenCountSelect(props: {
  value: number | null;
  steps: number[];
  defaultLabel: string;
  ariaLabel: string;
  disabled: boolean;
  onChange: (next: number | null) => void;
  testID?: string;
}) {
  const options = () => {
    const value = props.value;
    return value === null || props.steps.includes(value) ? props.steps : [...props.steps, value].sort((a, b) => a - b);
  };
  const label = (count: number) => t("settings.openchamber.defaults.compaction.tokens", { count: formatCompactNumber(count) });
  return (
    <Select
      testID={props.testID}
      label={props.ariaLabel}
      value={props.value === null ? DEFAULT_OPTION : String(props.value)}
      options={[{ value: DEFAULT_OPTION, title: props.defaultLabel }, ...options().map((count) => ({ value: String(count), title: label(count) }))]}
      onValueChange={(next) => {
        const picked = next === DEFAULT_OPTION ? null : Number(next);
        if (picked !== props.value) props.onChange(picked);
      }}
      disabled={props.disabled}
      triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
    />
  );
}

function BufferSelect(props: { value: CompactionBuffer | null; disabled: boolean; onChange: (next: CompactionBuffer | null) => void; testID?: string }) {
  const steps: CompactionBuffer[] = BUFFER_PERCENT_STEPS.map((percent) => `${percent}%`);
  const options = () => {
    const value = props.value;
    return value === null || steps.includes(value) ? steps : [...steps, value];
  };
  const label = (option: CompactionBuffer) => {
    const key = String(option);
    return key.endsWith("%")
      ? new NumberFormat(currentIntlLocale(), { style: "percent", maximumFractionDigits: 1 }).format(Number.parseFloat(key) / 100)
      : t("settings.openchamber.defaults.compaction.tokens", { count: formatCompactNumber(Number(key)) });
  };
  const defaultLabel = () => t("settings.openchamber.defaults.compaction.bufferDefault");
  return (
    <Select
      testID={props.testID}
      label={t("settings.openchamber.defaults.compaction.buffer")}
      value={props.value === null ? DEFAULT_OPTION : String(props.value)}
      options={[{ value: DEFAULT_OPTION, title: defaultLabel() }, ...options().map((option) => ({ value: String(option), title: label(option) }))]}
      onValueChange={(next) => {
        const picked = next === DEFAULT_OPTION ? null : next.endsWith("%") ? next : Number(next);
        if (picked !== props.value) props.onChange(picked);
      }}
      disabled={props.disabled}
      triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
    />
  );
}

export type LoadedCompaction = { config: Config; version: string | null };

export type CompactionSettingsProps = {
  loadConfig?: () => Promise<Config>;
  held?: HeldAnswer<LoadedCompaction>;
  fetchOpenCodeVersion?: () => Promise<string | null>;
  writeCompaction?: (change: CompactionChange) => Promise<{ ok: boolean; status: number }>;
  testID?: string;
};

const noVersion = () => Promise.resolve(null);
const unavailableWrite = () => Promise.reject(new Error("The compaction settings are unavailable."));

export function CompactionSettings(props: CompactionSettingsProps) {
  const values = signal<CompactionValues | null>(null);
  let saved: CompactionValues | null = null;
  let writes = 0;
  const latestFieldWrite: Partial<Record<keyof CompactionValues, number>> = {};
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const read = async (): Promise<LoadedCompaction> => {
    const [config, version] = await Promise.all([
      props.loadConfig ? props.loadConfig() : opencodeClient.getConfig(null),
      (props.fetchOpenCodeVersion ?? noVersion)().catch(() => null),
    ]);
    return { config, version };
  };
  cleanup((props.held ?? heldAnswer<LoadedCompaction>()).follow(read, ({ config, version }) => {
    if (writes > 0) return;
    saved = readCompaction(config, readsLegacyBackgroundFlag(version));
    values.set(saved);
  }, () => undefined));

  const save = async (change: CompactionChange) => {
    const write = ++writes;
    const [field] = Object.keys(change).filter((key): key is keyof CompactionValues => key in change);
    if (!field) return;
    latestFieldWrite[field] = write;
    const current = values();
    if (current) values.set({ ...current, ...change });
    reportSettingsSaveState("saving");
    try {
      const response = await (props.writeCompaction ?? unavailableWrite)(change);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (saved) saved = { ...saved, ...change };
      reportSettingsSaveState("saved");
      opencodeClient.clearConfigCache();
    } catch {
      reportSettingsSaveState("error");
      const restored = saved;
      const shown = values();
      if (restored && shown && latestFieldWrite[field] === write) values.set({ ...shown, [field]: restored[field] });
    }
  };

  const loading = () => values() === null;
  const autoOff = () => values()?.auto === false;

  return (
    <SettingsSection testID={props.testID}
      title={t("settings.openchamber.defaults.compaction.title")}
      description={t("settings.openchamber.defaults.compaction.projectNote")}
      contentClass="space-y-1"
    >
      <SettingsFieldRow
        settingsItem="sessions.compaction-keep"
        label={t("settings.openchamber.defaults.compaction.keep")}
        info={t("settings.openchamber.defaults.compaction.keepInfo")}
      >
        <TokenCountSelect
          testID={part("keep")}
          value={values()?.keepTokens ?? null}
          steps={KEEP_STEPS}
          defaultLabel={t("settings.openchamber.defaults.compaction.keepDefault", { count: formatCompactNumber(OPENCODE_DEFAULT_KEEP_TOKENS) })}
          ariaLabel={t("settings.openchamber.defaults.compaction.keep")}
          disabled={loading()}
          onChange={(keepTokens) => void save({ keepTokens })}
        />
      </SettingsFieldRow>
      <SettingsCheckboxRow
        testID={part("auto")}
        settingsItem="sessions.compaction-auto"
        checked={values()?.auto ?? true}
        disabled={loading()}
        onChange={(auto: boolean) => void save({ auto })}
        label={t("settings.openchamber.defaults.compaction.auto")}
        info={t("settings.openchamber.defaults.compaction.autoInfo")}
      />
      <View class="gap-1 ps-6">
        <SettingsFieldRow
          settingsItem="sessions.compaction-buffer"
          label={t("settings.openchamber.defaults.compaction.buffer")}
          info={t("settings.openchamber.defaults.compaction.bufferInfo")}
        >
          <BufferSelect
            testID={part("buffer")}
            value={values()?.buffer ?? null}
            disabled={loading() || autoOff()}
            onChange={(buffer) => void save({ buffer })}
          />
        </SettingsFieldRow>
        <SettingsCheckboxRow
          testID={part("background")}
          settingsItem="sessions.background-compaction"
          checked={values()?.background ?? true}
          disabled={loading() || autoOff()}
          onChange={(background: boolean) => void save({ background })}
          label={t("settings.openchamber.defaults.compaction.background")}
          info={t("settings.openchamber.defaults.compaction.backgroundInfo")}
        />
      </View>
    </SettingsSection>
  );
}

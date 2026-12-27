import { computed, signal } from "nsh";

import type { getSkillSwitchState } from "@/stores/skillSwitch";
import type { DiscoveredSkill } from "@/stores/useSkillsStore";

import { t } from "../lib/i18n";
import { SettingsChipGroup, SettingsFieldRow } from "./settings-section";
import { toast } from "./toast";

type SkillUse = "auto" | "manual" | "off";
type SwitchState = ReturnType<typeof getSkillSwitchState>;

export type SkillUseFieldProps = {
  skill: DiscoveredSkill | null;
  directory: string | null;
  manual: boolean;
  onManualChange: (manual: boolean) => void;
  manualLocked: boolean;
  skillSwitchState?: SwitchState | null;
  setSkillEnabled?: (skill: DiscoveredSkill, enabled: boolean, directory?: string | null) => Promise<boolean>;
  testID?: string;
};

const ALWAYS_ON: SwitchState = { enabled: true, rule: null, switchable: true };

export function SkillUseField(props: SkillUseFieldProps) {
  const saving = signal(false);
  const state = () => (props.skill ? props.skillSwitchState ?? ALWAYS_ON : ALWAYS_ON);
  const unknown = () => props.skill !== null && props.skillSwitchState == null;
  const value = (): SkillUse => !state().enabled ? "off" : props.manual ? "manual" : "auto";
  const locked = () => saving() || unknown() || !state().switchable;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const options = computed(() => {
    const choices = [
      {
        value: "auto" as const,
        label: t("settings.skills.page.use.auto"),
        tooltip: t("settings.skills.page.use.autoHint"),
        disabled: locked() || (props.manual && props.manualLocked),
        testID: id("auto"),
      },
      {
        value: "manual" as const,
        label: t("settings.skills.page.use.manual"),
        tooltip: t("settings.skills.page.field.disableModelInvocationHint"),
        disabled: locked() || (!props.manual && props.manualLocked),
        testID: id("manual"),
      },
    ];
    return props.skill ? [...choices, {
      value: "off" as const,
      label: t("settings.skills.page.use.off"),
      tooltip: t("settings.skills.page.switch.offHint"),
      disabled: locked(),
      testID: id("off"),
    }] : choices;
  });

  const ruleNote = () => {
    if (unknown()) return t("settings.skills.page.use.unknown");
    const { enabled, rule, switchable } = state();
    if (!rule || (rule.effect === "deny" && switchable)) return undefined;
    const values = { rule: rule.resource, path: rule.path ?? "" };
    if (enabled) {
      return rule.path
        ? t("settings.skills.page.switch.keptOnByRule", values)
        : t("settings.skills.page.switch.keptOnByRuleNoFile", values);
    }
    return rule.path
      ? t("settings.skills.page.switch.offByRule", values)
      : t("settings.skills.page.switch.offByRuleNoFile", values);
  };

  const switchSkill = async (on: boolean): Promise<boolean> => {
    const { skill, setSkillEnabled, directory } = props;
    if (!skill) return false;
    saving.set(true);
    let saved: boolean;
    try {
      saved = await setSkillEnabled?.(skill, on, directory) ?? false;
    } catch {
      saved = false;
    } finally {
      saving.set(false);
    }
    if (!saved) toast.error(t("settings.skills.page.switch.failed"));
    return saved;
  };

  const change = async (next: SkillUse) => {
    if (next === value() || options().find((option) => option.value === next)?.disabled !== false) return;
    const { manual, onManualChange, directory } = props;
    const name = props.skill?.name;
    if (next === "off") {
      await switchSkill(false);
      return;
    }
    if (!state().enabled && !(await switchSkill(true))) return;
    if (props.skill?.name !== name || props.directory !== directory) return;
    if ((next === "manual") !== manual) onManualChange(next === "manual");
  };

  return (
    <SettingsFieldRow
      label={t("settings.skills.page.use.label")}
      info={t("settings.skills.page.use.info")}
      infoTestID={id("info")}
      description={ruleNote()}
    >
      <SettingsChipGroup
        testID={id("choices")}
        value={value()}
        options={options()}
        onChange={(next: SkillUse) => { void change(next); }}
        accessibilityLabel={t("settings.skills.page.use.label")}
      />
    </SettingsFieldRow>
  );
}

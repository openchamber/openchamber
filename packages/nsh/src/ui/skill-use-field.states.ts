import type { SkillUseFieldProps } from "./skill-use-field";

type SwitchState = NonNullable<SkillUseFieldProps["skillSwitchState"]>;

export const skillUseFieldSkill: NonNullable<SkillUseFieldProps["skill"]> = {
  id: "review",
  name: "Review",
  path: "/workspace/skills/review/SKILL.md",
  scope: "project",
  source: "opencode",
};

const rulePath = "/workspace/opencode.json";
const exactDeny: SwitchState["rule"] = { resource: "skill:review", effect: "deny", path: rulePath };

export const skillUseFieldOn: SwitchState = { enabled: true, switchable: true, rule: null };
export const skillUseFieldOff: SwitchState = { enabled: false, switchable: true, rule: exactDeny };

const TWO_CHIPS_A_ROW = 206;

type StateOptions = {
  width?: number;
  direction?: "ltr" | "rtl";
  draft?: boolean;
  manual?: boolean;
  manualLocked?: boolean;
  write?: "pending" | "fail";
};

function state(name: string, switchState: SwitchState | null, options: StateOptions = {}) {
  const { width = 392, direction = "ltr", draft, manual = false, manualLocked = false, write } = options;
  return {
    id: `skill-use-field-${name}`,
    width,
    direction,
    write,
    switchState,
    props: { skill: draft ? null : skillUseFieldSkill, directory: `/workspace/${name}`, manual, manualLocked },
  };
}

export type SkillUseFieldState = ReturnType<typeof state>;

export const skillUseFieldStates = [
  state("auto", skillUseFieldOn),
  state("manual", skillUseFieldOn, { manual: true }),
  state("off", skillUseFieldOff),
  state("off-and-manual", skillUseFieldOff, { manual: true }),
  state("draft", null, { draft: true }),
  state("auto-locked", skillUseFieldOn, { manualLocked: true }),
  state("manual-locked", skillUseFieldOn, { manual: true, manualLocked: true }),
  state("unknown", null),
  state("allowed", {
    enabled: true, switchable: true, rule: { resource: "skill:*", effect: "allow", path: null },
  }),
  state("blocked", {
    enabled: false, switchable: false, rule: { resource: "skill:*", effect: "deny", path: null },
  }),
  state("narrow", {
    enabled: false, switchable: false, rule: { resource: "skill:review", effect: "deny", path: null },
  }, { width: TWO_CHIPS_A_ROW }),
  state("rtl", {
    enabled: true, switchable: true, rule: {
      resource: "skill:re*", effect: "allow", path: "/workspace/config/permissions/shared/review-skills/opencode.json",
    },
  }, { direction: "rtl", width: 304 }),
  state("blocked-by-file", {
    enabled: false, switchable: false, rule: { resource: "skill:re*", effect: "deny", path: rulePath },
  }),
  state("before-save", skillUseFieldOn, { write: "pending" }),
  state("before-error", skillUseFieldOff, { write: "fail" }),
  state("wide", skillUseFieldOn, { width: 608 }),
] satisfies readonly SkillUseFieldState[];

export const skillUseFieldOptions = ["auto", "manual", "off"] as const;
export const skillUseFieldErrorID = "skill-use-field-error-toast";

export function skillUseFieldColumns(from: string): readonly SkillUseFieldState[][] {
  const selected = skillUseFieldStates.find(({ id }) => id === from);
  return selected ? [[selected]] : [skillUseFieldStates.slice(0, 8), skillUseFieldStates.slice(8)];
}

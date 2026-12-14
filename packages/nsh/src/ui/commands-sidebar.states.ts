import type { Command } from "@/stores/useCommandsStore";

export const COMMANDS_UNIT = "commands-sidebar";
export const PROJECT = { id: "tools", path: "/work/tools", label: "Workflow tools" };
export const OTHER_PROJECT = { id: "other", path: "/work/other", label: "Other checkout" };
export const CUSTOM: Command = { name: "release", scope: "project", description: "Prepare the release for a long-running branch", template: "List the changes", agent: "build", model: "source/example", subagent: true };
export const BUILTIN: Command = { name: "review", description: "Review the current edits", scope: "user", isBuiltIn: true };
export const ITEMS: Command[] = [
  { name: "z-check", scope: "user", description: "Check the package" }, CUSTOM, BUILTIN,
  { name: "init", isBuiltIn: true }, { name: "new-command", scope: "user" }, { name: "release-copy", scope: "project" },
  { name: "also-a-skill", scope: "user" },
];
export const SKILL_NAMES = [{ name: "also-a-skill" }];

export type CommandsState = {
  id: string;
  commands: Command[];
  selected?: string;
  width?: number;
  noProject?: boolean;
  mobile?: boolean;
  locale?: "ar" | "uk";
  hold?: boolean;
  fail?: "create" | "delete";
};

export const commandsSidebarStates: readonly CommandsState[] = [
  { id: COMMANDS_UNIT, commands: ITEMS, selected: "release" },
  { id: `${COMMANDS_UNIT}-empty`, commands: [] },
  { id: `${COMMANDS_UNIT}-only-skills`, commands: [{ name: "also-a-skill" }], selected: "also-a-skill" },
  { id: `${COMMANDS_UNIT}-builtin-only`, commands: [BUILTIN] },
  { id: `${COMMANDS_UNIT}-custom-only`, commands: [CUSTOM] },
  { id: `${COMMANDS_UNIT}-no-project`, commands: ITEMS, noProject: true },
  { id: `${COMMANDS_UNIT}-mobile`, commands: ITEMS, mobile: true, width: 340 },
  { id: `${COMMANDS_UNIT}-narrow`, commands: ITEMS, width: 195 },
  { id: `${COMMANDS_UNIT}-rtl`, commands: ITEMS, locale: "ar" },
  { id: `${COMMANDS_UNIT}-uk`, commands: ITEMS, locale: "uk" },
  { id: `${COMMANDS_UNIT}-pending`, commands: ITEMS, mobile: true, hold: true },
  { id: `${COMMANDS_UNIT}-create-failed`, commands: ITEMS, mobile: true, fail: "create" },
  { id: `${COMMANDS_UNIT}-delete-failed`, commands: ITEMS, mobile: true, fail: "delete" },
];

export function commandsState(id: string | null | undefined): CommandsState {
  return commandsSidebarStates.find((state) => state.id === id) ?? commandsSidebarStates[0];
}

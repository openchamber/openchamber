import type { Command, CommandConfig } from "@/stores/useCommandsStore";

import type { CommandDraft } from "./commands-page";

export type CommandsPageScenario = "edit" | "legacy" | "new" | "empty";

export type CommandsPageStoreState = {
  selectedCommandName: string | null;
  commands: Command[];
  commandDraft: CommandDraft | null;
};

const REVIEW: Command = {
  name: "review",
  description: "Review the staged changes before a commit",
  agent: "build",
  model: "opencode-go/deepseek-v4.1-flash",
  subagent: true,
  template: "Review the staged diff with $ARGUMENTS in mind.\n\n!`git diff --staged`\n\n@AGENTS.md",
};

const LEGACY: Command = {
  name: "legacy-review",
  description: "",
  template: "Review $ARGUMENTS",
  legacy: true,
  path: "/home/me/.config/opencode/command/legacy-review.md",
};

export const commandsPageScenarios = {
  edit: { selectedCommandName: "review", commands: [REVIEW, LEGACY], commandDraft: null },
  legacy: { selectedCommandName: "legacy-review", commands: [REVIEW, LEGACY], commandDraft: null },
  new: {
    selectedCommandName: "deploy",
    commands: [REVIEW, LEGACY],
    commandDraft: { name: "deploy", scope: "user", description: "Deploy the current branch", template: "" },
  },
  empty: { selectedCommandName: null, commands: [REVIEW, LEGACY], commandDraft: null },
} satisfies Record<CommandsPageScenario, CommandsPageStoreState>;

export const COMMANDS_PAGE_SCENARIO_BUTTONS: readonly CommandsPageScenario[] = ["edit", "legacy", "new", "empty"];

const ARRIVING_COMMAND: Command = { name: "arriving", template: "An unrelated command" };

export const commandsPageFixtureLateCommand = ARRIVING_COMMAND;

export function createCommandsPageFixtureWrites(publish: (name: string, config: Partial<CommandConfig>) => void) {
  let current: { name: string; config: Partial<CommandConfig>; finish: (success: boolean) => void } | null = null;
  return {
    hold: (name: string, config: Partial<CommandConfig>) => new Promise<boolean>((finish) => {
      current = { name, config, finish };
    }),
    publish: () => {
      if (current) publish(current.name, current.config);
    },
    finish: (success: boolean) => {
      const pending = current;
      current = null;
      pending?.finish(success);
    },
  };
}

export type CommandsPageState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
};

export const commandsPageStates: readonly CommandsPageState[] = [
  { id: "commands-page-base", width: 640, height: 900, direction: "ltr" },
  { id: "commands-page-narrow", width: 360, height: 1000, direction: "ltr" },
  { id: "commands-page-rtl", width: 640, height: 900, direction: "rtl" },
];

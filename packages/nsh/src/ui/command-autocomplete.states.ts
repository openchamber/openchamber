import type { GuestCommandEntry } from "@/lib/guests/commands";
import type { Command } from "@/stores/useCommandsStore";
import type { CSSProperties } from "react";

export type CommandAutocompleteState = {
  id: string;
  line: number;
  width: number;
  height: number;
  anchorY: number;
  direction: "ltr" | "rtl";
  query: string;
  sessionId?: string;
  style?: CSSProperties;
  interactive?: boolean;
  commands?: readonly Command[];
  mobile?: boolean;
  goalModeEnabled?: boolean;
  draft?: boolean;
  translated?: boolean;
  isolated?: boolean;
};

const PREFIX = "command-autocomplete";
export const interactiveCommandAutocomplete = `${PREFIX}-interactive`;
export const commandAutocompleteStates: readonly CommandAutocompleteState[] = [
  { id: interactiveCommandAutocomplete, line: 0, width: 440, height: 306, anchorY: 264, direction: "ltr", query: "", interactive: true },
  { id: `${PREFIX}-session`, line: 0, width: 630, height: 306, anchorY: 264, direction: "ltr", query: "", sessionId: "session-fixture" },
  { id: `${PREFIX}-scopes`, line: 1, width: 440, height: 147, anchorY: 143, direction: "ltr", query: "apply-patch" },
  {
    id: `${PREFIX}-below`, line: 1, width: 392, height: 147, anchorY: 0, direction: "ltr", query: "",
    style: { top: "16px", bottom: "auto", maxHeight: "120px" },
  },
  { id: `${PREFIX}-empty`, line: 2, width: 320, height: 108, anchorY: 101, direction: "ltr", query: "zzzzzzzzzzzzz" },
  { id: `${PREFIX}-narrow`, line: 2, width: 248, height: 108, anchorY: 101, direction: "ltr", query: "oc-narrow-a-very-long-command-name-for-the-composer" },
  { id: `${PREFIX}-rtl`, line: 2, width: 420, height: 108, anchorY: 101, direction: "rtl", query: "oc-rtl" },
  { id: `${PREFIX}-goal-hidden`, line: 3, width: 320, height: 108, anchorY: 101, direction: "ltr", query: "goal" },
  { id: `${PREFIX}-reference-row`, line: 3, width: 380, height: 108, anchorY: 101, direction: "ltr", query: "oc-scroll" },
  { id: `${PREFIX}-guest`, line: 3, width: 320, height: 108, anchorY: 101, direction: "ltr", query: "oc-tool" },
  {
    id: `${PREFIX}-mobile`, line: 0, width: 378, height: 180, anchorY: 0, direction: "ltr", query: "",
    style: { top: "48px", bottom: "auto", maxHeight: "120px" }, sessionId: "session-fixture", mobile: true, isolated: true,
  },
  {
    id: `${PREFIX}-goal-visible`, line: 0, width: 380, height: 108, anchorY: 101, direction: "ltr", query: "goal",
    goalModeEnabled: false, isolated: true,
  },
  ...(["user", "project"] as const).map((scope): CommandAutocompleteState => ({
    id: `${PREFIX}-goal-${scope}`, line: 0, width: 380, height: 108, anchorY: 101, direction: "ltr", query: "goal",
    commands: [{ name: "goal", description: "My goal", scope }], isolated: true,
  })),
  {
    id: `${PREFIX}-draft`, line: 0, width: 400, height: 108, anchorY: 101, direction: "ltr", query: "workspace-review",
    commands: [], draft: true, isolated: true,
  },
  {
    id: `${PREFIX}-translated`, line: 0, width: 400, height: 108, anchorY: 101, direction: "rtl", query: "handoff-review",
    commands: [], sessionId: "session-fixture", translated: true, isolated: true,
  },
];

export const autocompleteCommands: readonly Command[] = [
  { name: "goal", description: "OpenCode goal", fromOpenCode: true },
  { name: "apply-patch", description: "Apply the proposed patch", scope: "project" },
  { name: "apply-patch-fix", description: "Apply the saved fix", scope: "user", agent: "build", model: "fixture/model" },
  { name: "apply-patch-plan" },
  { name: "oc-narrow-a-very-long-command-name-for-the-composer", description: "Eine ausführliche Beschreibung für einen sehr langen Befehlsnamen", scope: "project" },
  { name: "oc-rtl", description: "معاينة التغييرات المحلية قبل تطبيقها على المشروع", scope: "user" },
  { name: "oc-scroll", description: "First   details", scope: "project" },
  { name: "init", description: "Prepare an initialization file", fromOpenCode: true },
  { name: "review", description: "Inspect proposed edits", fromOpenCode: true },
];

export const autocompleteGuest: GuestCommandEntry = {
  guestId: "fixture-guest",
  guestName: "Fixture Tools",
  command: { name: "oc-tool", description: "Run the extension tool" },
};

export function commandAutocompleteFixtureLines(stateId?: string) {
  const states = commandAutocompleteStates.filter((state) => stateId ? state.id === stateId : !state.isolated);
  return [...new Set(states.map((state) => state.line))].map((line) => states.filter((state) => state.line === line));
}

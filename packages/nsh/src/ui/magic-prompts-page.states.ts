export const MAGIC_UNIT = "magic-prompts-page";
export const VISIBLE = "git.commit.generate.visible";
export const INSTRUCTIONS = "git.commit.generate.instructions";
export const PROJECT = { id: "parent", path: "/work/parent", label: "A project with a long name", icon: null };
export const CHAT_PROJECT = { id: "chat", path: "/work/chat", label: "Chat project" };
export const WORKTREE = { id: "parent-wt", path: "/work/parent/.worktrees/feature", label: "Feature worktree" };
export const GLOBAL_VISIBLE = "Use the project's commit vocabulary.";
export const PROJECT_VISIBLE = "Use the project's release-note vocabulary.";
export const GLOBAL_INSTRUCTIONS = "Summarize the changed files and mention the feature that a user sees.";

export type PromptFixtureState = {
  id: string;
  width?: number;
  locale?: "ar" | "uk";
  group?: string;
  noProject?: boolean;
  overrides?: boolean;
  projectOverrides?: boolean;
  badProject?: boolean;
  badGlobal?: boolean;
  pendingRead?: boolean;
  holdWrite?: boolean;
  failWrite?: boolean;
  holdRefresh?: boolean;
};

export const magicPromptsPageStates: readonly PromptFixtureState[] = [
  { id: MAGIC_UNIT },
  { id: `${MAGIC_UNIT}-no-project`, noProject: true },
  { id: `${MAGIC_UNIT}-loading`, pendingRead: true },
  { id: `${MAGIC_UNIT}-load-error`, badGlobal: true },
  { id: `${MAGIC_UNIT}-global-overrides`, overrides: true },
  { id: `${MAGIC_UNIT}-project-overrides`, overrides: true, projectOverrides: true },
  { id: `${MAGIC_UNIT}-project-invalid`, badProject: true },
  { id: `${MAGIC_UNIT}-saving`, holdWrite: true },
  { id: `${MAGIC_UNIT}-resetting`, overrides: true, holdWrite: true },
  { id: `${MAGIC_UNIT}-write-error`, failWrite: true },
  { id: `${MAGIC_UNIT}-stale-read`, overrides: true, holdRefresh: true },
  { id: `${MAGIC_UNIT}-walkthrough`, group: "walkthrough" },
  { id: `${MAGIC_UNIT}-fusion`, group: "session.fusion" },
  { id: `${MAGIC_UNIT}-narrow`, width: 350, overrides: true },
  { id: `${MAGIC_UNIT}-rtl`, locale: "ar" },
  { id: `${MAGIC_UNIT}-uk`, locale: "uk" },
];

export function magicPromptState(id: string | null | undefined) {
  return magicPromptsPageStates.find((state) => state.id === id) ?? magicPromptsPageStates[0];
}

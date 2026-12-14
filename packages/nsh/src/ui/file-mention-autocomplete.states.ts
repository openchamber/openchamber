import type { ProjectFileSearchHit } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";

export const FILE_MENTION_DIRECTORY = "/work/app";

export type FileMentionAgentRow = { name: string; displayName: string; description?: string; mode: "subagent" | "primary" | "all" };

export const fileMentionAgents: readonly FileMentionAgentRow[] = [
  { name: "build", displayName: "Build", description: "Builds the feature end to end", mode: "subagent" },
  { name: "docs", displayName: "Docs", description: "Writes and edits product documentation", mode: "subagent" },
  { name: "explore", displayName: "Explore", description: "Fast codebase lookup: where something is defined or used", mode: "subagent" },
  { name: "general", displayName: "General", description: "General-purpose agent for researching complex questions", mode: "all" },
  { name: "plan", displayName: "Plan", description: "Plans a change before any code is written", mode: "subagent" },
  { name: "review", displayName: "Review", description: "Second look at a local change before it is called done", mode: "subagent" },
  { name: "simplify", displayName: "Simplify", description: "Cleans up recently changed code without changing behavior", mode: "subagent" },
  { name: "write", displayName: "Write", description: "Writes text people read", mode: "subagent" },
];

export const fileMentionProjectTabs = {
  selectedPath: `${FILE_MENTION_DIRECTORY}/src/lib/path-utils.ts`,
  openPaths: [`${FILE_MENTION_DIRECTORY}/README.md`, `${FILE_MENTION_DIRECTORY}/docs/screens/composer.png`],
};

const hit = (relativePath: string): ProjectFileSearchHit => {
  const name = relativePath.split("/").pop() ?? relativePath;
  return {
    name,
    path: `${FILE_MENTION_DIRECTORY}/${relativePath}`,
    relativePath,
    extension: name.includes(".") ? name.split(".").pop()?.toLowerCase() : undefined,
  };
};

export type FileMentionAnswer = { files: readonly ProjectFileSearchHit[]; directories: readonly ProjectFileSearchHit[] } | null;

const answers: Map<string, FileMentionAnswer> = new Map([
  ["chat", {
    files: [
      hit("src/components/chat/ChatInput.tsx"),
      hit("src/components/chat/FileMentionAutocomplete.tsx"),
      hit("src/components/chat/message/parts/toolRow/toolPathRendering.tsx"),
      hit("docs/chat.md"),
      hit("package.json"),
      hit("src/components/chat/chat.css"),
    ],
    directories: [hit("src/components/chat")],
  }],
  ["zzz", { files: [], directories: [] }],
  ["qqq", null],
]);

export const fileMentionAnswer = (query: string): FileMentionAnswer | undefined => answers.get(query);

const session = (id: string, title: string, updated: number, archived?: number): Session => {
  const time: Session["time"] = { created: updated - 1_000, updated };
  if (archived !== undefined) time.archived = archived;
  return {
    id,
    projectID: "prj_app",
    directory: FILE_MENTION_DIRECTORY,
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time,
  };
};

export const fileMentionSessions: readonly Session[] = [
  session("ses_parser", "Fix the bug in parser", 1_767_000_300_000),
  session("ses_render", "Fix the bug in render", 1_767_000_200_000, 1_767_000_250_000),
];

export type FileMentionAutocompleteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  listsSessions: boolean;
  searchQuery: string;
  typed: boolean;
};

const state = (
  id: string,
  searchQuery: string,
  extra: { width?: number; direction?: "ltr" | "rtl"; listsSessions?: boolean; typed?: boolean } = {},
): FileMentionAutocompleteState => ({
  id,
  width: extra.width ?? 480,
  direction: extra.direction ?? "ltr",
  listsSessions: extra.listsSessions ?? false,
  searchQuery,
  typed: extra.typed ?? false,
});

export const fileMentionAutocompleteStates: readonly FileMentionAutocompleteState[] = [
  state("file-mention-start", ""),
  state("file-mention-results", "chat"),
  state("file-mention-loading", "qqq"),
  state("file-mention-empty", "zzz"),
  state("file-mention-sessions", "fix the", { listsSessions: true }),
  state("file-mention-agents-query", "doc"),
  state("file-mention-typed", "chat", { typed: true }),
  state("file-mention-narrow", "chat", { width: 240 }),
  state("file-mention-rtl", "", { direction: "rtl" }),
];

export const FILE_MENTION_FRAME_HEIGHT = 320;

export const FILE_MENTION_QUERY_HEIGHT = 32;

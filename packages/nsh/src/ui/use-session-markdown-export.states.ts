import type { SessionNode } from "@/components/session/sidebar/types";
import type { SessionMessageRecord } from "@/lib/exportSession";
import type { Session } from "@/lib/opencode/model";

export const exportUnit = "use-session-markdown-export";

export type ExportState = {
  id: string;
  width: number;
  locale: "en" | "ar";
  start: "request" | "idle";
  tree: "single" | "many" | "leaf";
  history?: "waiting" | "empty" | "error" | "partial" | "partial-single";
  missingDirectory?: boolean;
  desktop?: boolean;
  sheet?: boolean;
};

const state = (suffix: string, overrides: Partial<Omit<ExportState, "id">> = {}): ExportState => ({
  id: `${exportUnit}${suffix}`,
  width: 1280,
  locale: "en",
  start: "request",
  tree: "single",
  ...overrides,
});

export const sessionMarkdownExportStates: readonly ExportState[] = [
  state(""),
  state("-idle", { start: "idle" }),
  state("-many", { tree: "many" }),
  state("-narrow", { width: 296, tree: "many" }),
  state("-sheet", { width: 390, sheet: true, tree: "many" }),
  state("-rtl", { locale: "ar", tree: "many" }),
  state("-loading", { tree: "leaf", history: "waiting" }),
  state("-missing-directory", { tree: "leaf", missingDirectory: true }),
  state("-empty", { tree: "leaf", history: "empty" }),
  state("-error", { tree: "leaf", history: "error" }),
  state("-download", { tree: "leaf" }),
  state("-saved", { tree: "leaf", desktop: true }),
  state("-partial", { tree: "many", history: "partial" }),
  state("-partial-single", { history: "partial-single" }),
];

export function sessionMarkdownExportState(id: string) {
  return sessionMarkdownExportStates.find((candidate) => candidate.id === id) ?? sessionMarkdownExportStates[0];
}

export const exportFrameHeight = 800;
export const exportDirectory = "/markdown-export";
export const exportFilename = "release-notes.md";
export const savedExportPath = `/downloads/${exportFilename}`;

const session = (id: string, title: string, parentID?: string): Session => ({
  id,
  title,
  parentID,
  directory: exportDirectory,
  projectID: "markdown-export-project",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

export const exportSession = session("export-root", "Release notes");
const first = session("export-first", "First subtask", exportSession.id);
const second = session("export-second", "", exportSession.id);
const nested = session("export-nested", "Nested subtask", first.id);
const node = (session: Session, children: SessionNode[] = []): SessionNode => ({ session, children, worktree: null });

export const exportTrees = {
  leaf: node(exportSession),
  single: node(exportSession, [node(first)]),
  many: node(exportSession, [node(first, [node(nested)]), node(second)]),
};

export const exportHistory = async (state: ExportState, sessionID: string): Promise<SessionMessageRecord[]> => {
  if ((state.history === "partial" || state.history === "partial-single") && sessionID === first.id) throw new Error("Child history unavailable");
  if (state.history === "error") throw new Error("History unavailable");
  if (state.history === "empty") return [];
  if (state.history === "waiting") return new Promise(() => {});
  const messageID = `${sessionID}-message`;
  return [{
    info: { id: messageID, sessionID, role: "user", time: { created: 1 } },
    parts: [{ id: `${messageID}-text`, type: "text", messageID, sessionID, text: `Notes for ${sessionID}` }],
  }];
};

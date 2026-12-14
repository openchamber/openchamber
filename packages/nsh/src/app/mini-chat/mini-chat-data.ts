import type { Accessor } from "nsh";

import { isChatDirectoryForHome } from "@/lib/chatDirectoryRoots";
import type { ChatRoots } from "@/lib/chatDirectoryRoots";
import { normalizePath } from "@/lib/pathNormalization";
import { findWorktreeHoldingDirectory } from "@/lib/worktrees/worktreePaths";
import type { useProjectsStore } from "@/stores/useProjectsStore";
import type { useSessionUIStore } from "@/sync/session-ui-store";
import type { useSessionWorktreeStore } from "@/sync/session-worktree-store";

import type { ChatData, ListedSession } from "../chat/chat-data";

type SessionUIState = ReturnType<typeof useSessionUIStore.getState>;
type ProjectsState = ReturnType<typeof useProjectsStore.getState>;
type Attachment = ReturnType<ReturnType<typeof useSessionWorktreeStore.getState>["getAttachment"]>;

export type FilesystemHome = { home: string; roots: ChatRoots } | null;

export type MiniChatData = ChatData & {
  branches: Accessor<readonly { directory: string; branch: string }[]>;
  home: Accessor<FilesystemHome>;
};

export type SessionPlace = { openDirectory: string | null; projectLabel: string | null; branchLabel: string | null };

export const UNAVAILABLE_AFTER_MS = 5000;

export const findSession = (sessions: readonly ListedSession[], id: string): ListedSession | undefined =>
  sessions.find((row) => row.id === id);

export const isChatContext = (directory: string | null | undefined, home: FilesystemHome): boolean =>
  isChatDirectoryForHome(directory, home?.home, home?.roots);

const compactPath = (value: string, home: string | undefined): string => {
  if (!value) return "";
  if (home && value === home) return "~";
  if (home && value.startsWith(`${home}/`)) return `~/${value.slice(home.length + 1)}`;
  const segments = value.split("/").filter(Boolean);
  if (segments.length <= 3) return value;
  return `.../${segments.slice(-3).join("/")}`;
};

export function resolveSessionPlace(input: {
  sessionId: string;
  sessionDirectory: string | null;
  fallbackDirectory: string;
  chatContext: boolean;
  ui: SessionUIState;
  attachment: Attachment;
  projects: ProjectsState;
  branches: readonly { directory: string; branch: string }[];
  home: FilesystemHome;
}): SessionPlace {
  const metadata = input.ui.worktreeMetadata.get(input.sessionId);
  const attachment = input.attachment;
  const sessionDirectory = normalizePath(input.sessionDirectory) ?? "";
  const worktreeDirectory = normalizePath(metadata?.path || attachment?.cwd || attachment?.worktreeRoot || "") ?? "";
  const openDirectory = worktreeDirectory || sessionDirectory || normalizePath(input.fallbackDirectory) || "";

  let projectLabel: string | null = null;
  if (!input.chatContext) {
    const candidate = normalizePath(attachment?.worktreeRoot ?? null) || openDirectory;
    const matched = candidate
      ? input.projects.projects
        .map((entry) => ({ entry, path: normalizePath(entry.path) ?? "" }))
        .filter(({ path }) => path && (path === candidate || candidate.startsWith(`${path}/`)))
        .sort((left, right) => right.entry.path.length - left.entry.path.length)[0]?.entry ?? null
      : null;
    const project = matched ?? input.projects.getActiveProject();
    if (!project) projectLabel = compactPath(openDirectory, input.home?.home) || "OpenChamber";
    else projectLabel = project.label?.trim() || (project.path.split(/[\\/]/).filter(Boolean).at(-1) ?? project.path);
  }

  const gitBranch = openDirectory
    ? input.branches.find((entry) => normalizePath(entry.directory) === openDirectory)?.branch?.trim() || null
    : null;
  let catalogBranch: string | null = null;
  const candidate = worktreeDirectory || sessionDirectory;
  if (candidate) {
    for (const worktrees of input.ui.availableWorktreesByProject.values()) {
      const branch = findWorktreeHoldingDirectory(worktrees, candidate)?.branch?.trim();
      if (branch) {
        catalogBranch = branch;
        break;
      }
    }
  }
  const raw = gitBranch || metadata?.branch?.trim() || attachment?.branch?.trim() || catalogBranch;
  return { openDirectory, projectLabel, branchLabel: raw && raw !== "HEAD" ? raw : null };
}

export const samePlace = (a: SessionPlace, b: SessionPlace): boolean =>
  a.openDirectory === b.openDirectory && a.projectLabel === b.projectLabel && a.branchLabel === b.branchLabel;

import { platform } from "nsh";

import { scoreCommandPaletteFiles } from "@/components/ui/commandPaletteFilesState";
import { fileRowMatchRanges, projectRowMatchRanges } from "@/components/ui/commandPaletteMatches";
import type { ProjectEntry } from "@/lib/api/types";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { rankConversationMetadata, type ConversationMetadata } from "@/lib/search/conversationSearch";
import type { MatchRange } from "@/lib/search/matchSegments";
import { rankBySubsequence } from "@/lib/search/subsequenceSearch";
import type { SettingsPageSlug } from "@/lib/settings/metadata";
import { settingsPageTitleKey } from "@/lib/settings/pageTitle";
import { orderVisibleRootSessions } from "@/lib/sessionListOrder";
import { resolveSessionProject } from "@/lib/sessionProjectResolution";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import type { ShortcutActionId } from "@/lib/shortcuts";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import type { ContextPanelDirectoryState } from "@/stores/ui/types";
import type { WorktreeMetadata } from "@/types/worktree";
import { isMacOS } from "@/lib/utils";

import { toNshChord } from "../../host/shortcut-bridge";
import { translate } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import type { PaletteEntry } from "../../ui/command-palette/command-palette";
import type { IconName } from "../../ui/icon";
import { isSessionDirectoryListed } from "./switcher-items";

type Entries = readonly PaletteEntry[];
export type PaletteGroups = {
  openFiles?: Entries;
  commands?: Entries;
  settings?: Entries;
  sessions?: Entries;
  archivedSessions?: Entries;
  projects?: Entries;
};

type Ranges = ReadonlyArray<MatchRange>;
const entryRanges = (ranges: Ranges): [number, number][] => ranges.map(([start, end]) => [start, end]);

export type PaletteCommand = {
  id: string;
  title: string;
  icon?: PaletteEntry["icon"];
  guestIcon?: PaletteEntry["guestIcon"];
  detail?: string;
  keywords?: string;
  shortcutId?: ShortcutActionId;
  secondary?: boolean;
  onSelect: () => void;
};

export type PaletteSettingsPage = { slug: SettingsPageSlug; searchText: string; icon: IconName | "mcp" };

export type PaletteSources = {
  commands: readonly PaletteCommand[];
  settingsPages: readonly PaletteSettingsPage[];
  activeSessions: readonly Session[];
  archivedSessions: readonly Session[];
  projects: ProjectEntry[];
  pinnedSessionIds: Set<string>;
  sessionOrderRanks: ReadonlyMap<string, number>;
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>;
  worktreeMetadata: ReadonlyMap<string, WorktreeMetadata>;
  branches: ReadonlyMap<string, string | null>;
  shortcutOverrides: Record<string, string> | undefined;
  directory: string;
  contextPanel: ContextPanelDirectoryState | undefined;
  openSession: (session: Session) => void;
  openArchivedSession: (session: Session) => void;
  openSettingsPage: (slug: SettingsPageSlug) => void;
  openProject: (project: ProjectEntry) => void;
  openFile: (path: string) => void;
};

const SESSION_LIMIT = 7;
const ARCHIVED_SESSION_LIMIT = 3;
const RECENT_SESSIONS = 5;
const OPEN_FILES = 5;
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;

const matchesWordStarts = (text: string, query: string): boolean => {
  const words = text.toLowerCase().split(WORD_SEPARATOR).filter(Boolean);
  const tokens = query.toLowerCase().split(WORD_SEPARATOR).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => words.some((word) => word.startsWith(token)));
};

const displayPlatform = () => (platform.os === "macos" ? "macos" : platform.os === "windows" ? "windows" : "other");

const UNASSIGNED = "Unassigned";

export function shortcutLabel(id: ShortcutActionId | undefined, overrides: Record<string, string> | undefined): string | undefined {
  if (!id) return undefined;
  return formatShortcutOnPlatform(getEffectiveShortcutCombo(id, overrides), UNASSIGNED, displayPlatform());
}

const onMac = () => platform.os === "macos" || (platform.os === "web" && isMacOS());

export function paletteToggleKeys(overrides: Record<string, string> | undefined, mac = onMac()): string[] {
  const chord = toNshChord(getEffectiveShortcutCombo("open_command_palette", overrides).trim());
  return chord && !/\s/.test(chord) ? [chord.replace(/\bmod\b/, mac ? "cmd" : "ctrl")] : [];
}

export const settingsTitle = (slug: SettingsPageSlug) => translateUi(settingsPageTitleKey(slug));

const orderRoots = (sessions: readonly Session[], sources: PaletteSources) => orderVisibleRootSessions(
  sessions.filter((session) => isSessionDirectoryListed(resolveGlobalSessionDirectory(session), sources.projects, sources.availableWorktreesByProject)),
  sources.pinnedSessionIds,
  sources.sessionOrderRanks,
);

export function projectLabelFor(projects: ProjectEntry[], worktrees: Map<string, WorktreeMetadata[]>, directory: string | null): string | null {
  const normalized = normalizePath(directory);
  if (!normalized) return null;
  const project = resolveSessionProject(projects, worktrees, normalized, null);
  if (!project) return null;
  const root = normalizePath(project.path) ?? project.path;
  return project.label || root.split("/").pop() || root;
}

function sessionLabels(sources: PaletteSources) {
  const projectLabel = (directory: string | null) => projectLabelFor(sources.projects, sources.availableWorktreesByProject, directory);
  const branch = (sessionId: string, directory: string | null): string | null => {
    const own = sources.worktreeMetadata.get(sessionId)?.branch;
    if (own) return own.trim() || null;
    const normalized = normalizePath(directory);
    return normalized ? sources.branches.get(normalized)?.trim() || null : null;
  };
  const registeredWorktree = (directory: string | null): string => {
    const normalized = normalizePath(directory);
    if (!normalized) return "";
    let best: { path: string; branch: string; label: string } | null = null;
    for (const worktrees of sources.availableWorktreesByProject.values()) {
      for (const worktree of worktrees) {
        const path = normalizePath(worktree.path);
        if (!path || (normalized !== path && !normalized.startsWith(`${path}/`))) continue;
        if (best && best.path.length >= path.length) continue;
        best = { path, branch: worktree.branch, label: worktree.label };
      }
    }
    return best ? `${best.branch} ${best.label}` : "";
  };
  const metadata = (session: Session, archived: boolean): ConversationMetadata => {
    const directory = resolveGlobalSessionDirectory(session);
    return {
      sessionId: session.id,
      title: session.title ?? "",
      projectLabel: projectLabel(directory),
      worktreeLabel: branch(session.id, directory) ?? registeredWorktree(directory),
      directory,
      archived,
      updatedAt: (archived ? session.time?.archived : undefined) ?? session.time?.updated,
    };
  };
  const place = (session: Session) => {
    const directory = resolveGlobalSessionDirectory(session);
    return { project: projectLabel(directory) ?? undefined, branch: branch(session.id, directory) ?? undefined };
  };
  return { metadata, place };
}

export type PaletteFileHit = { path: string; name: string; relativePath: string };

const FILE_SEARCH_LIMIT = 40;
const FILE_SEARCH_LIMIT_WITH_NESTED = 100;

export type PaletteFileSearch = {
  directory: string;
  nestedWorktreePaths: readonly string[];
  searchFiles: (directory: string, query: string, limit: number, signal: AbortSignal) => Promise<readonly PaletteFileHit[]>;
  openFile: (path: string) => void;
};

export async function paletteFileEntries(search: PaletteFileSearch, query: string, signal: AbortSignal): Promise<PaletteEntry[]> {
  const root = normalizePath(search.directory);
  if (!root || !query) return [];
  const excluded = search.nestedWorktreePaths
    .map((path) => normalizePath(path))
    .filter((path): path is string => Boolean(path) && Boolean(path?.startsWith(`${root}/`)))
    .map((path) => `${path}/`);
  const hits = await search.searchFiles(root, query, excluded.length > 0 ? FILE_SEARCH_LIMIT_WITH_NESTED : FILE_SEARCH_LIMIT, signal);
  const files = hits
    .map((file) => ({ path: normalizePath(file.path) ?? file.path, name: file.name, relativePath: file.relativePath }))
    .filter((file) => !excluded.some((prefix) => file.path.startsWith(prefix)));
  const key = JSON.stringify([root, query]);
  return scoreCommandPaletteFiles(files, query, key, key).map(({ item, score, ranges }) => {
    const row = fileRowMatchRanges(item.relativePath || item.name, ranges);
    return {
      id: `file:${item.path}`,
      label: row.name,
      ranges: entryRanges(row.nameRanges),
      path: row.directory || undefined,
      pathRanges: entryRanges(row.directoryRanges),
      filePath: item.path,
      score,
      select: () => search.openFile(item.path),
    };
  });
}

export function paletteGroups(sources: PaletteSources, query: string): PaletteGroups {
  const labels = sessionLabels(sources);
  const sessionEntry = (session: Session, score: number, ranges: Ranges, archived = false): PaletteEntry => ({
    id: `session:${session.id}`,
    label: session.title || translate("commandPalette.session.untitled"),
    icon: "chat-ai-3",
    detail: labels.place(session).project,
    branch: labels.place(session).branch,
    fill: true,
    score,
    ranges: entryRanges(ranges),
    select: () => (archived ? sources.openArchivedSession(session) : sources.openSession(session)),
  });
  const commandEntry = (command: PaletteCommand, score: number, ranges: Ranges): PaletteEntry => ({
    id: command.id,
    label: command.title,
    icon: command.icon,
    guestIcon: command.guestIcon,
    detail: command.detail,
    shortcut: shortcutLabel(command.shortcutId, sources.shortcutOverrides),
    score,
    ranges: entryRanges(ranges),
    select: command.onSelect,
  });
  const active = orderRoots(sources.activeSessions, sources);

  if (!query) {
    const root = normalizePath(sources.directory);
    const openFiles = root ? (sources.contextPanel?.tabs ?? [])
      .filter((tab) => tab.mode === "file" && tab.targetPath)
      .sort((left, right) => right.touchedAt - left.touchedAt)
      .slice(0, OPEN_FILES)
      .flatMap((tab): PaletteEntry[] => {
        const path = normalizePath(tab.targetPath ?? "");
        if (!path) return [];
        const relativePath = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
        const slash = relativePath.lastIndexOf("/");
        return [{
          id: `open-file:${path}`,
          label: slash === -1 ? relativePath : relativePath.slice(slash + 1),
          path: slash === -1 ? undefined : relativePath.slice(0, slash),
          filePath: path,
          score: 0,
          select: () => sources.openFile(path),
        }];
      }) : [];
    return {
      openFiles,
      sessions: active.slice(0, RECENT_SESSIONS).map((session) => sessionEntry(session, 0, [])),
      commands: sources.commands.filter((command) => !command.secondary).map((command) => commandEntry(command, 0, [])),
    };
  }

  const commandCandidates = sources.commands.filter((command) => matchesWordStarts(command.title, query));
  const keywordCandidates = sources.commands.filter((command) => command.keywords
    && !matchesWordStarts(command.title, query)
    && matchesWordStarts(`${command.title} ${command.keywords}`, query));
  const commands = [
    ...rankBySubsequence(commandCandidates, query, (command) => command.title),
    ...rankBySubsequence(keywordCandidates, query, (command) => `${command.title} ${command.keywords}`),
  ].slice(0, SESSION_LIMIT).map(({ item, score, ranges }) => commandEntry(item, score, ranges));

  const settings = rankBySubsequence(
    sources.settingsPages.map((page) => ({ ...page, title: settingsTitle(page.slug) })).filter((page) => matchesWordStarts(page.searchText, query)),
    query,
    (page) => page.searchText,
    { limit: SESSION_LIMIT },
  ).map(({ item, score, ranges }): PaletteEntry => ({
    id: `settings:${item.slug}`,
    label: item.title,
    icon: item.icon,
    score,
    ranges: entryRanges(ranges),
    select: () => sources.openSettingsPage(item.slug),
  }));

  const archived = orderRoots(sources.archivedSessions, sources);
  const byId = new Map([...active, ...archived].map((session) => [session.id, session]));
  const rank = (sessions: readonly Session[], isArchived: boolean, options: { limit: number; titlesOnly?: boolean }) => (
    rankConversationMetadata(sessions.map((session) => labels.metadata(session, isArchived)), query, options).flatMap((match) => {
      const session = byId.get(match.sessionId);
      return session ? [sessionEntry(session, -match.score, match.titleRanges, isArchived)] : [];
    })
  );

  const projects = rankBySubsequence(
    sources.projects
      .map((project) => ({ project, displayName: project.label || project.path.split("/").pop() || project.path, searchText: `${project.label || ""} ${project.path}` }))
      .filter((entry) => matchesWordStarts(entry.searchText, query)),
    query,
    (entry) => entry.searchText,
    { limit: SESSION_LIMIT },
  ).map(({ item, score, ranges }): PaletteEntry => {
    const matched = projectRowMatchRanges({ label: item.project.label, path: item.project.path, displayName: item.displayName }, ranges);
    return {
      id: `project:${item.project.id}`,
      label: item.displayName,
      path: item.project.path,
      pathRanges: entryRanges(matched.pathRanges),
      icon: "folder",
      score,
      ranges: entryRanges(matched.nameRanges),
      select: () => sources.openProject(item.project),
    };
  });

  return {
    commands,
    settings,
    sessions: rank(active, false, { limit: SESSION_LIMIT }),
    archivedSessions: rank(archived, true, { limit: ARCHIVED_SESSION_LIMIT, titlesOnly: true }),
    projects,
  };
}

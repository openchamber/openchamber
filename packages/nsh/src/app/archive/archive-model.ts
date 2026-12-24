import { effect, untracked } from "nsh";
import { useShallow } from "zustand/react/shallow";

import type { ConversationResultProject } from "@/components/search/conversationResultContext";
import { useGoneFolderProbe } from "@/components/session/sidebar/list/goneFolderArchive";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { formatProjectLabel } from "@/components/session/sidebar/utils";
import {
  selectActiveArchiveSessions,
  selectArchiveParentTitles,
  useListedArchivedSessions,
} from "@/components/views/archive/sessionSelectors";
import { archivedSessionRoots, useArchiveProjects } from "@/components/views/archive/useArchiveProjects";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { refreshSpaceArchives, useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { formatDirectoryName } from "@/lib/utils";
import { loadWorktreeArchives, useWorktreeArchivesByProject } from "@/lib/worktrees/worktreeArchive";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { isSessionDirectoryAdmitted } from "@/sync/session-admission-rule";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { ArchiveBucket, ArchiveWorktreeGroup } from "../../ui/archive-view";
import { opencodeProjects } from "../projects/opencode-projects";

const OTHER_BUCKET_KEY = "\u0000other";
const BUCKET_ORDER = { project: 0, space: 1, other: 2 } as const;

export const directoryOf = (session: Session): string | null => normalizePath(resolveGlobalSessionDirectory(session));
const lastFolder = (path: string): string => path.split("/").filter(Boolean).pop() || path;
const archivedAt = (session: Session): number => session.time?.archived ?? session.time?.updated ?? 0;

export function archiveModel() {
  const projects = useHook(useArchiveProjects);
  const worktreesByProject = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const homeDirectory = select(useDirectoryStore, (state) => state.homeDirectory);
  const listed = useHook(useListedArchivedSessions);
  const active = useHook(() => useGlobalSessionsStore(useShallow(selectActiveArchiveSessions)));
  const parentTitlePairs = useHook(() => useGlobalSessionsStore(useShallow(selectArchiveParentTitles)));
  const status = select(useGlobalSessionsStore, (state) => state.status);
  const spaceArchives = select(useSpaceArchivesStore, (state) => state.byDirectory);
  const goneDirectories = select(useFolderPresenceStore, (state) => state.missing);
  const archivesByProject = useHook(useWorktreeArchivesByProject);
  const authoritativeProjects = opencodeProjects();

  untracked(() => { void refreshSpaceArchives().catch(() => undefined); });
  effect(() => {
    const paths = projects().map((project) => project.path);
    untracked(() => { for (const path of paths) void loadWorktreeArchives(path).catch(() => undefined); });
  });

  const candidates = memo(() => [...listed(), ...active()]);
  useHook(() => useGoneFolderProbe(candidates()));
  const ownershipProjects = memo(() => projects().flatMap((project) => {
    const normalizedPath = normalizePath(project.path);
    return normalizedPath ? [{ id: project.id, normalizedPath }] : [];
  }));
  const owners = memo(() => createSessionOwnershipIndex(
    candidates(), ownershipProjects(), worktreesByProject(), false, [],
    authoritativeProjects(), [], undefined, [], undefined, goneDirectories(),
  ).bySessionId);

  const isSpaceArchive = (directory: string | null | undefined): boolean => Boolean(directory && spaceArchives()?.has(directory));
  const admits = (directory: string | null): boolean => isSessionDirectoryAdmitted(directory, projects(), worktreesByProject()) || isSpaceArchive(directory);
  const labelOf = (directory: string): string => spaceArchives()?.get(directory)?.name
    ?? (directory ? formatDirectoryName(directory, homeDirectory()) || directory : t("sessions.archivePage.otherProjects"));

  const sessions = memo(() => listed().filter((session) => {
    const directory = directoryOf(session);
    return admits(directory) || Boolean(directory && goneDirectories().has(directory) && owners().has(session.id));
  }).sort((left, right) => archivedAt(right) - archivedAt(left)));

  const parentTitles = memo(() => {
    const pairs = parentTitlePairs();
    const titles = new Map<string, string>();
    for (let index = 0; index < pairs.length; index += 2) titles.set(pairs[index], pairs[index + 1]);
    return titles;
  });

  const buckets = memo((): ArchiveBucket[] => {
    const byKey = new Map<string, ArchiveBucket>();
    const bucketFor = (key: string, create: () => Omit<ArchiveBucket, "sessions">): ArchiveBucket => {
      const existing = byKey.get(key);
      if (existing) return existing;
      const bucket = { ...create(), sessions: [] };
      byKey.set(key, bucket);
      return bucket;
    };
    const projectBucket = (root: string) => {
      const project = projects().find((entry) => normalizePath(entry.path) === root);
      return bucketFor(root, () => ({
        key: root,
        kind: "project",
        label: formatProjectLabel(project?.label?.trim() || lastFolder(root)),
        directory: root,
        projectId: project?.id,
      }));
    };
    const archiveRoots = archivedSessionRoots(archivesByProject());
    for (const session of sessions()) {
      const directory = directoryOf(session);
      if (directory && isSpaceArchive(directory)) {
        bucketFor(directory, () => ({ key: directory, kind: "space", label: labelOf(directory), directory })).sessions.push(session);
        continue;
      }
      const root = archiveRoots.get(session.id) ?? normalizePath(owners().get(session.id)?.projectRoot ?? null);
      if (root) {
        projectBucket(root).sessions.push(session);
        continue;
      }
      bucketFor(OTHER_BUCKET_KEY, () => ({
        key: OTHER_BUCKET_KEY, kind: "other", label: t("sessions.archivePage.other"), directory: "",
      })).sessions.push(session);
    }
    for (const [root, entry] of archivesByProject()) if (entry.archives.length > 0) projectBucket(root);
    return [...byKey.values()].sort((left, right) => BUCKET_ORDER[left.kind] - BUCKET_ORDER[right.kind] || left.label.localeCompare(right.label));
  });

  const worktreeGroups = (bucket: ArchiveBucket): ArchiveWorktreeGroup[] => {
    const held = new Map(bucket.sessions.map((session) => [session.id, session]));
    return (archivesByProject().get(bucket.directory)?.archives ?? []).map((archive) => ({
      archive,
      sessions: archive.sessionIds
        .flatMap((id) => held.get(id) ?? [])
        .sort((left, right) => (right.time?.archived ?? 0) - (left.time?.archived ?? 0)),
    }));
  };

  const projectById = memo(() => new Map(projects().map((project): [string, ConversationResultProject] => [project.id, {
    id: project.id,
    label: formatProjectLabel(project.label?.trim() || formatDirectoryName(project.path, homeDirectory()) || project.path),
    icon: project.icon,
    color: project.color,
    iconImage: project.iconImage,
    iconBackground: project.iconBackground,
  }])));

  return {
    projects, ownershipProjects, worktreesByProject, homeDirectory, candidates, owners, sessions, buckets, parentTitles, status,
    spaceArchives, goneDirectories, authoritativeProjects, projectById, isSpaceArchive, admits, labelOf, worktreeGroups,
  };
}

export type ArchiveModel = ReturnType<typeof archiveModel>;

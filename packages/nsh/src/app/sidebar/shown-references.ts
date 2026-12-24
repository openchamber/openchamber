import type { Accessor } from "nsh";

import type { SessionSidebarTimelineEntry, SessionSidebarWorkEntry } from "@/components/session/sidebar/sessionSidebarRowModel";
import { sidebarSectionActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import { isFiledInFolder, type buildFolderMembershipIndex, type buildSidebarWorkIndex } from "@/components/session/sidebar/works/sidebarWorks";
import { getLinkedSidebarChanges, getLinkedSidebarIssues } from "@/lib/linkedIssues";
import { normalizePath } from "@/lib/pathNormalization";
import { useRepositoryUrlMatcher, type RepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { linkedWorkItem, repositoryThread } from "@/lib/trackedItems/fromLinks";
import { trackedItemKey, type TrackedItem } from "@/lib/trackedItems/model";
import { getGitHubPrStatusKey } from "@/stores/useGitHubPrStatusStore";

import { useShownReferences, type ShownReferences } from "../../ported/components/session/sidebar/list/useShownReferences";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameData } from "../../state/same-data";

type Rows = {
  pinnedItems: ReadonlyArray<{ node: SessionNode }>;
  pinnedWorktrees: readonly SessionSidebarWorkEntry[];
  workEntries: readonly SessionSidebarWorkEntry[];
  customEntries: ReadonlyMap<string, readonly SessionSidebarWorkEntry[]>;
  timeEntries: readonly SessionSidebarTimelineEntry[] | null;
  groupWorks: ReturnType<typeof buildSidebarWorkIndex>["groupWorks"];
  folderByMember: ReturnType<typeof buildFolderMembershipIndex>;
  projectSections: ReadonlyArray<{ project: { id: string }; groups: readonly SessionGroup[] }>;
  branches: ReadonlyMap<string, string | null>;
  view: { collapsedActivities: ReadonlySet<string>; collapsedProjects: ReadonlySet<string> };
};
type RowSources = { [Name in keyof Rows]: Accessor<Rows[Name]> };

export function shownReferences(rows: RowSources, matcher: RepositoryUrlMatcher): ShownReferences {
  const { collapsedActivities, collapsedProjects } = rows.view();
  const branches = new Map<string, { directory: string; branch: string }>();
  const items = new Map<string, TrackedItem>();
  const addBranch = (directory: string | null, branch: string | null | undefined) => {
    const trimmed = branch?.trim();
    if (directory && trimmed) branches.set(getGitHubPrStatusKey(directory, trimmed), { directory, branch: trimmed });
  };
  const addItem = (item: TrackedItem) => items.set(trackedItemKey(item), item);
  const addNode = (node: SessionNode) => {
    addBranch(normalizePath(node.worktree?.path ?? null), node.worktree?.branch);
    for (const change of getLinkedSidebarChanges(node.session, matcher)) {
      if (change.repository) addItem(repositoryThread(change.repository.thread, change.repository));
    }
    for (const issue of getLinkedSidebarIssues(node.session, matcher)) {
      if (issue.source === "repository") addItem(repositoryThread(issue.ref.thread, issue.ref));
      else if (issue.source === "tracker") addItem(linkedWorkItem(issue));
    }
    node.children.forEach(addNode);
  };
  const addGroup = (group: SessionGroup) => {
    group.sessions.forEach(addNode);
    if (group.isMain || group.isArchivedBucket) return;
    const directory = normalizePath(group.directory ?? null);
    addBranch(directory, group.branch?.trim() || rows.branches().get(directory || ""));
  };
  const addEntry = (entry: SessionSidebarTimelineEntry | SessionSidebarWorkEntry) => {
    if (entry.kind === "session") addNode(entry.item.node);
    else if (entry.kind === "group") addGroup(entry.group);
  };
  rows.pinnedItems().forEach((item) => addNode(item.node));
  rows.pinnedWorktrees().forEach(addEntry);
  if (!collapsedActivities.has("work")) rows.workEntries().forEach(addEntry);
  for (const [id, entries] of rows.customEntries()) {
    if (!collapsedActivities.has(sidebarSectionActivityKey(id))) entries.forEach(addEntry);
  }
  const timeEntries = rows.timeEntries();
  if (!timeEntries) {
    for (const section of rows.projectSections()) {
      if (!collapsedProjects.has(section.project.id)) section.groups.filter((group) => !group.isArchivedBucket).forEach(addGroup);
    }
  } else if (!collapsedActivities.has("timeline")) {
    const folderByMember = rows.folderByMember();
    timeEntries.forEach(addEntry);
    for (const ref of rows.groupWorks()) if (isFiledInFolder(ref, folderByMember)) addGroup(ref.group);
    for (const section of rows.projectSections()) {
      section.groups.find((group) => group.isMain)?.sessions
        .filter((node) => folderByMember.get(node.session.id)?.projectId === section.project.id).forEach(addNode);
    }
  }
  return { branches: [...branches.values()], items: [...items.values()] };
}

export function followShownReferences(rows: RowSources): void {
  const matcher = useHook(() => useRepositoryUrlMatcher());
  const shown = memo(() => shownReferences(rows, matcher()), sameData);
  useHook(() => useShownReferences(shown()));
}

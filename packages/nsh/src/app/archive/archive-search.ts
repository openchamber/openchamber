import type { Accessor } from "nsh";

import { requestReasoningReveal } from "@/components/chat/search/reasoningReveal";
import { conversationContextFromLocation, type ConversationResultContext } from "@/components/search/conversationResultContext";
import { effectiveSearchScope, useSearchScopes } from "@/components/search/searchScopes";
import { useSearchFailureText } from "@/components/search/searchStatusText";
import { resolveSidebarSessionLocations, type SidebarSessionLocation } from "@/components/session/sidebar/recent/sessionLocation";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { formatProjectLabel, formatSessionDateLabel } from "@/components/session/sidebar/utils";
import { useArchiveConversationSearch, type ConversationResult } from "@/components/views/archive/useArchiveConversationSearch";
import { useMessageSearch } from "@/hooks/useMessageSearch";
import { leadWithMatch, splitSnippet } from "@/lib/messageSearch";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { searchScopeQuery } from "@/lib/search/omniQuery";
import { useSidebarSpaces } from "@/lib/spaces/spaces-store";
import { useGitAllBranches } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { ArchiveBucket, ArchiveConversationSearch, ArchiveMessageMatches, ArchiveSearchRequest } from "../../ui/archive-view";
import { directoryOf, type ArchiveModel } from "./archive-model";

const PAGE_SIZE = 100;
const NO_SESSIONS: readonly Session[] = [];
const NO_DIRECTORIES: readonly string[] = [];
const NO_LOCATIONS: ReadonlyMap<string, SidebarSessionLocation> = new Map();

export function openArchiveSearchHit(sessionId: string, messageId: string | null): void {
  if (messageId !== null) requestReasoningReveal(null);
  void openSessionLink(sessionId, messageId);
}

export function archiveSearch(model: ArchiveModel, request: Accessor<ArchiveSearchRequest | null>): Accessor<ArchiveConversationSearch> {
  const messageSearchEnabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const scopes = useHook(() => useSearchScopes());
  const spaces = useHook(() => useSidebarSpaces());
  const storedBranches = useHook(() => useGitAllBranches(true));
  const searching = memo(() => request() !== null);
  const text = memo(() => request()?.text ?? "");
  const bucket = memo(() => request()?.bucket ?? null);
  const searched = memo(() => request()?.sessions ?? NO_SESSIONS);
  const query = memo(() => searchScopeQuery(effectiveSearchScope(request()?.scope ?? "everything", scopes())));

  const worktrees = memo(() => [...model.worktreesByProject()].flatMap(([projectRoot, entries]) => (
    entries.map((worktree) => ({ ...worktree, projectRoot: normalizePath(projectRoot), directory: normalizePath(worktree.path) }))
  )));
  const projectRootOf = (session: Session): string | null => normalizePath(model.owners().get(session.id)?.projectRoot ?? null);

  const directories = memo((): readonly string[] => {
    if (!searching()) return NO_DIRECTORIES;
    const found = new Set<string>();
    const add = (directory: string | null) => { if (directory) found.add(directory); };
    const selected = bucket();
    if (!selected) {
      for (const project of model.ownershipProjects()) add(project.normalizedPath);
      for (const worktree of worktrees()) add(worktree.directory);
    } else if (selected.kind === "project") {
      add(selected.directory);
      for (const worktree of worktrees()) if (worktree.projectRoot === selected.directory) add(worktree.directory);
      for (const session of model.candidates()) if (projectRootOf(session) === selected.directory) add(directoryOf(session));
    }
    for (const session of searched()) add(directoryOf(session));
    return [...found];
  });

  const projectLabelFor = (session: Session, directory: string | null): string | null => {
    if (directory && model.isSpaceArchive(directory)) return model.labelOf(directory);
    const owner = model.owners().get(session.id);
    if (!owner) return null;
    const label = model.projects().find((project) => project.id === owner.projectId)?.label?.trim();
    return formatProjectLabel(label || owner.projectRoot.split("/").filter(Boolean).pop() || owner.projectRoot);
  };
  const worktreeLabelFor = (session: Session, directory: string | null): string | null => {
    const worktree = worktrees().find((entry) => entry.directory === directory);
    if (worktree) return [worktree.label, worktree.branch, worktree.path].filter(Boolean).join(" ");
    const owner = model.owners().get(session.id);
    if (owner?.kind !== "worktree") return null;
    return owner.scopeDirectory.split("/").filter(Boolean).pop() || owner.scopeDirectory;
  };
  const metadataItems = memo(() => searching() ? searched().map((session) => {
    const directory = directoryOf(session);
    return {
      sessionId: session.id,
      title: session.title || t("sessions.sidebar.session.untitled"),
      projectLabel: projectLabelFor(session, directory),
      worktreeLabel: worktreeLabelFor(session, directory),
      directory,
      archived: true,
      updatedAt: session.time?.archived ?? session.time?.updated,
    };
  }) : []);
  const isAdmitted = memo(() => {
    const searchedDirectories = new Set(directories());
    const gone = model.goneDirectories();
    const admits = model.admits;
    return (directory: string | null) => Boolean(directory && searchedDirectories.has(directory) && (admits(directory) || gone.has(directory)));
  });

  const conversation = useHook(() => useArchiveConversationSearch(searched(), {
    enabled: searching(),
    text: text(),
    lifecycle: "archived",
    searchIn: directories().length === 0 ? "titles" : query().searchIn,
    author: query().author,
    metadataItems: metadataItems(),
    directories: directories(),
    isAdmitted: isAdmitted(),
    branchOnly: true,
    pageSize: PAGE_SIZE,
  }));
  const failure = useHook(() => useSearchFailureText(conversation().contentStatus, query().searchIn === "messages"));

  const locations = memo(() => {
    if (!searching()) return NO_LOCATIONS;
    const projects = model.ownershipProjects();
    return resolveSidebarSessionLocations({
      sessions: model.candidates(),
      projects: projects.map((project) => ({ ...project, label: model.projectById().get(project.id)?.label ?? project.normalizedPath })),
      ownerBySessionId: createSessionOwnershipIndex(
        model.candidates(), projects, model.worktreesByProject(), false, [], model.authoritativeProjects(), spaces(),
      ).bySessionId,
      spaceLabelById: new Map(spaces().map((space) => [space.id, space.name])),
      availableWorktreesByProject: model.worktreesByProject(),
      gitBranches: new Map([...nativeSidebarLists().branches, ...storedBranches()]),
      homeDirectory: model.homeDirectory(),
      hideBranchMatchingProjectLabel: false,
    });
  });
  const searchedById = memo(() => new Map(searched().map((session) => [session.id, session])));

  const context = (result: ConversationResult, mobile: boolean): ConversationResultContext => {
    const session = searchedById().get(result.sessionId);
    const directory = normalizePath(result.directory ?? session?.directory ?? null);
    const location = locations().get(result.sessionId);
    const spaceArchive = directory ? model.spaceArchives()?.get(directory) : undefined;
    const projectId = location?.projectId ?? null;
    const extras: NonNullable<ConversationResultContext["extras"]>[number][] = [];
    const parentTitle = session?.parentID ? model.parentTitles().get(session.parentID) : null;
    if (parentTitle) extras.push({ key: "parent", text: parentTitle, dir: "auto", priority: "yield" });
    if (!mobile) {
      extras.push({
        key: "date",
        text: formatSessionDateLabel(session?.time?.archived ?? session?.time?.updated ?? Date.now()),
        dir: "auto",
        priority: "keep",
      });
    }
    return conversationContextFromLocation({
      location,
      directory,
      project: spaceArchive || !projectId ? null : model.projectById().get(projectId) ?? null,
      projectRoot: model.ownershipProjects().find((project) => project.id === projectId)?.normalizedPath ?? null,
      homeDirectory: model.homeDirectory(),
      folderOverride: spaceArchive?.name ?? null,
      extras,
    });
  };

  const rootByDirectory = memo(() => {
    const roots = new Map<string, string>();
    for (const session of model.candidates()) {
      const directory = directoryOf(session);
      const root = model.owners().get(session.id)?.projectRoot;
      if (directory && root && !roots.has(directory)) roots.set(directory, root);
    }
    return roots;
  });
  const ownerRootOf = (directory: string): string | undefined => {
    const longestFirst = (left: string, right: string) => right.length - left.length;
    return worktrees().filter((worktree) => worktree.directory === directory).flatMap((worktree) => worktree.projectRoot ?? []).sort(longestFirst)[0]
      ?? model.ownershipProjects().map((project) => project.normalizedPath)
        .filter((root) => directory === root || directory.startsWith(`${root}/`)).sort(longestFirst)[0]
      ?? rootByDirectory().get(directory);
  };
  const belongs = (target: ArchiveBucket, directory: string): boolean => {
    if (target.kind === "space") return directory === target.directory;
    const root = ownerRootOf(directory);
    return target.kind === "project" ? root === target.directory : !root && !model.isSpaceArchive(directory);
  };
  const countForBucket = (target: ArchiveBucket): number | null => {
    const counts = conversation().countsByDirectory;
    if (!counts) return null;
    let count = 0;
    for (const [directory, found] of counts) if (belongs(target, directory)) count += found;
    return count;
  };

  const expandedMatches = (sessionId: string): ArchiveMessageMatches => {
    const author = () => query().author;
    const matches = useHook(() => {
      const role = author();
      return useMessageSearch({
        query: text(), enabled: messageSearchEnabled(), limit: PAGE_SIZE, sessionId, lifecycle: "archived",
        role: role === "user" || role === "assistant" ? role : null,
      });
    });
    const state = () => matches().state;
    return {
      get status() {
        const current = state().status;
        return current === "idle" ? "loading" : current;
      },
      get hits() {
        const current = state();
        return "hits" in current ? current.hits.map((hit) => ({ id: hit.id, segments: leadWithMatch(splitSnippet(hit.snippet)) })) : [];
      },
      get pageError() { const current = state(); return current.status === "ready" && current.pageError === true; },
      get hasMore() { const current = state(); return current.status === "ready" && current.next !== null; },
      get loadingMore() { const current = state(); return current.status === "ready" && current.loadingMore; },
      loadMore: () => matches().loadMore(),
    };
  };

  return memo((): ArchiveConversationSearch => {
    const current = conversation();
    return {
      results: current.results,
      totalCount: current.totalCount,
      contentStatus: current.contentStatus,
      failure: failure(),
      countForBucket,
      context,
      excerptSegments: (result, mobile) => result.excerpt ? leadWithMatch(splitSnippet(result.excerpt.snippet), mobile ? 48 : 20) : [],
      loadMore: current.loadMore,
      expandedMatches: messageSearchEnabled() ? expandedMatches : undefined,
    };
  });
}

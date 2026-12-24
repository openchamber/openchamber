import { effect, signal, type Accessor } from "nsh";

import { operatorChildParentId } from "@/lib/sessionOperatorChild";
import type { ConversationResultProject } from "@/components/search/conversationResultContext";
import type { useSidebarRemoteWorks } from "@/components/session/sidebar/list/useSidebarRemoteWorks";
import { resolveSidebarSessionLocations, type SidebarSessionLocation } from "@/components/session/sidebar/recent/sessionLocation";
import type { SearchResultSection } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { useSidebarConversationSearch } from "@/components/session/sidebar/useSidebarConversationSearch";
import type { WorktreeMetadata } from "@/types/worktree";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import type { Session } from "@/lib/opencode/model";
import { searchScopeQuery, type SearchScope } from "@/lib/search/omniQuery";
import { formatDirectoryName } from "@/lib/utils";

import { isNativeChatDirectory } from "../../ported/components/session/sidebar/nativeSidebarLists";
import type { useSessionProjectCollection } from "../../ported/components/session/sidebar/list/sessionCollection";
import { resolveSidebarSearchScope, sidebarSearchMetadata } from "../../ported/components/session/sidebar/sidebarConversationSearch";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { SidebarProject } from "./collection";
import { workflowAgentParentId } from "./session-lineage";

type OwnershipIndex = ReturnType<typeof createSessionOwnershipIndex>;

export type SidebarSearchInput = {
  /** React's `view.isVisible && view.hasSessionSearchQuery`. */
  active: Accessor<boolean>;
  /** The trimmed query, React's `view.searchText`. */
  text: Accessor<string>;
  /** The effective scope (`effectiveSearchScope`), React's `view.searchScope`. */
  scope: Accessor<SearchScope>;
  collection: Accessor<ReturnType<typeof useSessionProjectCollection>>;
  archived: Accessor<Session[]>;
  projects: Accessor<SidebarProject[]>;
  worktreesByProject: Accessor<Map<string, WorktreeMetadata[]>>;
  branches: Accessor<Map<string, string | null>>;
  projectRootBranches: Accessor<Map<string, string | null>>;
  homeDirectory: Accessor<string | null>;
  remote: Accessor<ReturnType<typeof useSidebarRemoteWorks>>;
  showOtherMachines: Accessor<boolean>;
  /** The sidebar's ownership, React's `ownership.bySessionId`. */
  owners: Accessor<OwnershipIndex["bySessionId"]>;
  /** React's `searchOwnership`: the ownership index of the given sessions with no archived list. */
  ownershipOf: (sessions: Session[]) => OwnershipIndex;
};

const NO_REVEALED_SECTIONS: ReadonlySet<SearchResultSection> = new Set();
const EMPTY_SEARCH_LOCATIONS = new Map<string, SidebarSessionLocation>();
const EMPTY_SEARCH_PROJECTS = new Map<string, ConversationResultProject>();

// React's useExcludeChildSearchResults without the windowed child-link index: NSH's native
// session rows carry their parent, and NSH does not run sync/session-children-window.
const excludeChildSearchResults = (results: readonly ConversationResult[], sessions: readonly Session[]): ConversationResult[] => {
  if (results.length === 0) return [];
  // React's projectSession gives a dispatched agent its parent from metadata (sessionParentID);
  // native rows carry only the wire parent, so the metadata link is read here too.
  const parentOf = (session: Session) => session.parentID ?? workflowAgentParentId(session.metadata) ?? operatorChildParentId(session.metadata);
  const childIds = new Set(sessions.flatMap((session) => (parentOf(session) ? [session.id] : [])));
  return results.filter((result) => !childIds.has(result.sessionId));
};

/** The sidebar's conversation search, as React's SessionProjectCollection runs it. */
export function sidebarSearch(input: SidebarSearchInput) {
  const allSearchSessions = memo(() => [...input.collection().sessions, ...input.collection().chatSessions, ...input.archived()]);
  const searchKnownDirectories = memo(() => {
    const directories = new Set(input.collection().knownDirectories);
    for (const session of allSearchSessions()) {
      if (session.directory && isNativeChatDirectory(session.directory)) directories.add(session.directory);
    }
    return directories;
  });
  const scope = memo(() => resolveSidebarSearchScope({
    projects: input.projects(),
    worktrees: input.worktreesByProject(),
    knownDirectories: searchKnownDirectories(),
    isVSCode: false,
    nestedSessionOwners: input.collection().nestedSessionOwners,
    machineCheckouts: input.remote().machineWorks.ownership,
    showOtherMachines: input.showOtherMachines(),
  }));
  const metadata = memo(() => input.active() ? sidebarSearchMetadata({
    sessions: allSearchSessions(),
    isAdmitted: scope().isSessionAdmitted,
    owners: input.owners(),
    projects: input.projects(),
    worktrees: input.worktreesByProject(),
    goneArchivedIds: input.collection().goneArchivedIds,
  }) : []);
  const query = memo(() => searchScopeQuery(input.scope()));
  const conversation = useHook(() => useSidebarConversationSearch({
    enabled: input.active() && scope().available,
    text: input.text(),
    searchIn: query().searchIn,
    author: query().author,
    metadataItems: metadata(),
    isAdmitted: scope().isSessionAdmitted,
    directories: scope().directories,
  }));
  const results = memo(() => excludeChildSearchResults(conversation().results, allSearchSessions()));

  const revealed = signal<ReadonlySet<SearchResultSection>>(NO_REVEALED_SECTIONS);
  const revealKey = memo(() => `${input.text()}\0${input.scope()}`);
  effect(() => {
    revealKey();
    revealed.set(NO_REVEALED_SECTIONS);
  });
  const showMore = (section: SearchResultSection) => revealed.update((current) => new Set([...current, section]));

  const searchOwnership = memo(() => input.active() ? input.ownershipOf(allSearchSessions()) : null);
  const resultSessions = memo(() => {
    if (!input.active()) return [];
    const byId = new Map(allSearchSessions().map((session) => [session.id, session]));
    return results().flatMap((result) => byId.get(result.sessionId) ?? []);
  });
  const locationById = memo(() => {
    const ownership = searchOwnership();
    return ownership ? resolveSidebarSessionLocations({
      sessions: resultSessions(),
      projects: input.projects(),
      ownerBySessionId: ownership.bySessionId,
      spaceLabelById: input.remote().spaceLabelById,
      machineNameById: input.remote().machineNames,
      availableWorktreesByProject: input.worktreesByProject(),
      gitBranches: input.branches(),
      homeDirectory: input.homeDirectory(),
      rootBranchByProjectId: input.projectRootBranches(),
      hideBranchMatchingProjectLabel: false,
    }) : EMPTY_SEARCH_LOCATIONS;
  });
  const projectById = memo(() => input.active()
    ? new Map(input.projects().map((project): [string, ConversationResultProject] => [project.id, {
      id: project.id,
      label: project.label?.trim() || formatDirectoryName(project.normalizedPath, input.homeDirectory()) || project.normalizedPath,
      icon: project.icon,
      color: project.color,
      iconImage: project.iconImage,
      iconBackground: project.iconBackground,
    }]))
    : EMPTY_SEARCH_PROJECTS);
  const status = memo(() => conversation().contentStatus);
  const incomplete = memo(() => {
    const current = status();
    return current.kind === "loading" || (current.kind === "ready" && (current.indexing !== null || !current.lifecycleComplete));
  });
  const presentation = memo(() => ({
    query: input.text(),
    author: query().author,
    searchIn: query().searchIn,
    loadMore: conversation().loadMore,
    showMore,
  }));

  return {
    /** The row model's search arguments. */
    rowArgs: () => ({
      contentSearchResults: results(),
      revealedSearchSections: revealed(),
      searchSectionsWithMore: conversation().sectionsWithMore,
      searchIncomplete: incomplete(),
      searchLocationById: locationById(),
      searchProjectById: projectById(),
    }),
    presentation,
    status,
    totalCount: () => conversation().totalCount,
  };
}

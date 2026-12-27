import { effect, signal, type Accessor } from "nsh";

import type { Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";
import type { SessionGroup } from "@/components/session/sidebar/types";
import type { ProjectSection } from "@/components/session/sidebar/projects/sessionProjectRender";
import type { SessionSidebarBlock } from "@/components/session/sidebar/sessionSidebarBlocks";
import type { SessionSidebarTimelineEntry, SessionSidebarWorkEntry } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { DirectoryOwner } from "@/components/session/sidebar/sessions/sessionOwnership";
import type { useSidebarRemoteWorks } from "@/components/session/sidebar/list/useSidebarRemoteWorks";
import { deriveTimelineActivityItems } from "@/components/session/sidebar/recent/activitySections";
import { resolveSidebarSessionLocations } from "@/components/session/sidebar/recent/sessionLocation";
import { ACTIVITY_TITLE_KEY } from "@/components/session/sidebar/sessionSidebarActivityLabels";
import { sidebarSectionActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import { resolveVisibleSidebarSections } from "@/components/session/sidebar/sections/sectionMembership";
import { buildSidebarBlocks, resolveComputersMembership, resolveSidebarComputer } from "@/components/session/sidebar/sections/sidebarComputers";
import { useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { readSidebarClock, useSidebarLiveFacts, useSidebarSectionPlans } from "@/components/session/sidebar/sections/useSidebarLiveFacts";
import { buildSidebarWorkFacts } from "@/components/session/sidebar/sections/workFacts";
import {
  buildFolderMembershipIndex, buildSessionRootIndex, buildSidebarWorkIndex, isFiledInFolder, isGroupWork, buildWorktreeArchiveAnchors, orderInWorkWorks, orderSidebarWorks, selectInWorkSessions, type SidebarWorkRef,
} from "@/components/session/sidebar/works/sidebarWorks";
import { useClosePinnedWork } from "@/components/session/sidebar/works/useClosePinnedWork";
import { buildTimelineEntries } from "@/components/session/sidebar/list/timelineEntries";
import { isPathWithinProject } from "@/components/session/sidebar/utils";
import { getChatsRootFromDirectory } from "@/lib/chatDirectoryRoots";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { spaceOfCreationRequest } from "@/lib/spaces/space-creation-requests";
import { useRemovingWorktreePaths } from "@/lib/worktrees/worktreeRemovalState";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDraftsStore, type SessionDraft } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { normalizePath } from "@/lib/pathNormalization";
import { getSessionPinList, isSessionPinned } from "@/lib/sessionPins";
import {
  attentionFocusSection, DEFAULT_PIN_LIST, sidebarSectionReadsActivity, sidebarSectionReadsLiveState, sidebarSectionReadsPlans, type SidebarWorkFacts,
} from "@/lib/sidebarSections";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { getSessionLifecycleOrderValue } from "@/sync/session-ordering";

import type { useSessionProjectCollection } from "../../ported/components/session/sidebar/list/sessionCollection";
import { buildActiveSessionNode, listedAsRoot } from "../../ported/components/session/sidebar/list/sessionCollection";
import { isNativeChatDirectory } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { t } from "../../lib/i18n";
import { filesystemHome } from "../../sources/filesystem-home";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameData } from "../../state/same-data";
import { shallow } from "../../state/zustand-shallow";
import type { SidebarPage } from "../../ui/sidebar-page-row";
import type { SidebarPages } from "./pages";

type Collection = ReturnType<typeof useSessionProjectCollection>;
type ZoneProject = { id: string; label?: string; normalizedPath: string };

export type SidebarZonesInput = {
  collection: Accessor<Collection>;
  archivedSessions: Accessor<readonly Session[]>;
  pinnedSessionIds: Accessor<ReadonlySet<string>>;
  projectSections: Accessor<readonly ProjectSection[]>;
  sessionOwners: Accessor<ReadonlyMap<string, DirectoryOwner>>;
  projects: Accessor<readonly ZoneProject[]>;
  worktreesByProject: Accessor<ReadonlyMap<string, WorktreeMetadata[]>>;
  branches: Accessor<ReadonlyMap<string, string | null>>;
  projectRootBranches: Accessor<ReadonlyMap<string, string | null>>;
  homeDirectory: Accessor<string | null>;
  showSubagentSessions: Accessor<boolean>;
  mobileVariant: Accessor<boolean>;
  pages: SidebarPages;
  foldersMap: Accessor<Parameters<typeof buildFolderMembershipIndex>[1]>;
  runKeyBySessionId: Accessor<ReadonlyMap<string, string>>;
  remote: Accessor<ReturnType<typeof useSidebarRemoteWorks>>;
  isVisible: Accessor<boolean>;
  showOtherMachines: Accessor<boolean>;
  timeGrouping: Accessor<boolean>;
};

const NO_ENTRIES: readonly SessionSidebarWorkEntry[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
const NO_DRAFTS: readonly SessionDraft[] = [];

export function sidebarZones(input: SidebarZonesInput) {
  const display = select(useSessionDisplayStore, (state) => ({
    showChatsSection: state.showChatsSection,
    showPinnedSection: state.showPinnedSection,
    showWorkSection: state.showWorkSection,
    keepPinnedInPlace: state.keepPinnedInPlace,
    keepWorkInPlace: state.keepWorkInPlace,
    pinnedInWork: state.pinnedInWork,
    detailedZoneRows: state.detailedZoneRows,
    sections: state.sections,
    hiddenSections: state.hiddenSections,
  }), shallow);
  const work = select(useUIStore, (state) => ({ enabled: state.sessionWorkEnabled, doneHint: state.sessionDoneHintEnabled }), shallow);
  const sectionsUi = select(useSidebarSectionsUiStore, (state) => ({ draft: state.draft, draftIsNew: state.draftIsNew, focus: state.focus }), shallow);
  const sectionsView = memo(() => {
    const { draft, draftIsNew, focus } = sectionsUi();
    return { draft, draftIsNew, focus: focus ? attentionFocusSection(t("sessions.sidebar.sections.template.waiting")) : null };
  });
  const focusPending = select(useGlobalSessionsStore, (state): "loading" | "failed" | undefined => (
    state.hasLoaded ? undefined : state.status === "error" ? "failed" : "loading"
  ));
  const pages = input.pages.visible;

  const visibleSections = memo(() => resolveVisibleSidebarSections({
    sections: display().sections,
    hiddenSections: display().hiddenSections,
    draft: sectionsView().draft,
    draftIsNew: sectionsView().draftIsNew,
    focus: sectionsView().focus,
    show: { chats: display().showChatsSection, pinned: display().showPinnedSection, work: work().enabled && display().showWorkSection },
    keepWorkInPlace: display().keepWorkInPlace,
    keepPinnedInPlace: display().keepPinnedInPlace,
    customSections: true,
    pages: !input.mobileVariant(),
  }));

  const computers = memo(() => sectionsView().focus ? [] : input.remote().machineSidebars.map((machine) => resolveSidebarComputer(machine, {
    work: work().enabled, keepWorkInPlace: display().keepWorkInPlace, keepPinnedInPlace: display().keepPinnedInPlace,
  })));
  const listedSections = memo(() => [...visibleSections(), ...computers().flatMap((computer) => computer.sections)]);

  const chatGroup = memo((): SessionGroup | null => {
    const { chatSessions, childrenMap, nestedSessionIds } = input.collection();
    const chatsRoot = filesystemHome()?.roots.configured
      ?? chatSessions.map((session) => getChatsRootFromDirectory(session.directory)).find(Boolean)
      ?? null;
    if (!chatsRoot) return null;
    const folderScopes = [...new Set([chatsRoot, ...chatSessions.flatMap((session) => normalizePath(session.directory ?? null) ?? [])])]
      .map((directory) => ({ scopeKey: directory, directory }));
    return {
      id: "managed-chats", label: "", branch: null, description: null, isMain: true, worktree: null,
      directory: chatsRoot, folderScopeKey: chatsRoot, folderScopes, draftTarget: "chat",
      sessions: chatSessions
        .filter((session) => !session.time?.archived && listedAsRoot(session, nestedSessionIds, input.showSubagentSessions()))
        .map((session) => buildActiveSessionNode(childrenMap, session)),
    };
  });

  const workIndex = memo(() => buildSidebarWorkIndex(input.projectSections()));
  const sessionRootIndex = memo(() => buildSessionRootIndex(input.collection().rootSessions, input.collection().childrenMap));
  const worktreeArchive = memo(() => {
    const collection = input.collection();
    return buildWorktreeArchiveAnchors({
      groupWorks: workIndex().groupWorks,
      archivedSessions: input.archivedSessions(),
      orderedSessions: collection.orderedSessions,
      orderValueOf: (session) => getSessionLifecycleOrderValue(session, collection.sessionOrderRanks),
      isPinned: (session) => isSessionPinned(input.pinnedSessionIds(), session.directory, session.id),
      isTopLevel: (session) => listedAsRoot(session, collection.nestedSessionIds, input.showSubagentSessions()),
    });
  });
  const isPinnedWork = (ref: SidebarWorkRef): boolean => {
    if (ref.kind === "group") return ref.group.worktree?.pinnedAt !== undefined;
    const root = input.collection().sessionById.get(ref.rootSessionId);
    return Boolean(root && isSessionPinned(input.pinnedSessionIds(), root.directory, root.id));
  };
  useHook(() => useClosePinnedWork({
    orderedSessions: input.collection().orderedSessions,
    pinnedSessionIds: input.pinnedSessionIds(),
    sessionRootIndex: sessionRootIndex(),
    workIndex: workIndex(),
    isPinnedWork,
  }));

  const storedDrafts = select(useSessionDraftsStore, (state) => (state.runtimeKey === getRuntimeKey() ? state.drafts : NO_DRAFTS), sameData);
  const openDraftDirectory = select(useSessionUIStore, (state) => (
    !state.currentSessionId && state.newSessionDraft.open && state.newSessionDraft.target === "project"
      ? normalizePath(state.newSessionDraft.directoryOverride ?? null)
      : null
  ));
  const openDraftSpaceId = select(useSessionUIStore, (state) => (
    !state.currentSessionId && state.newSessionDraft.open ? spaceOfCreationRequest(state.newSessionDraft.pendingWorktreeRequestId) : null
  ));
  const draftPlacement = memo(() => {
    const byGroupKey = new Map<string, SessionDraft[]>();
    const rootDrafts: { draft: SessionDraft; projectId: string }[] = [];
    const sections = input.projectSections();
    for (const draft of [...storedDrafts()].sort((left, right) => right.updatedAt - left.updatedAt)) {
      const directory = normalizePath(draft.directory);
      if (!directory || (!input.showOtherMachines() && nodeIdOfLocation(directory))) continue;
      const section = sections.find((entry) => entry.project.id === draft.projectId)
        ?? sections
          .filter((entry) => isPathWithinProject(directory, entry.project.normalizedPath))
          .sort((left, right) => right.project.normalizedPath.length - left.project.normalizedPath.length)[0];
      if (!section) continue;
      const worktreeGroup = section.groups.find((group) => isGroupWork(group) && isPathWithinProject(directory, group.directory));
      const group = worktreeGroup ?? section.groups.find((entry) => entry.isMain);
      if (!group) continue;
      const groupKey = `${section.project.id}:${group.id}`;
      byGroupKey.set(groupKey, [...(byGroupKey.get(groupKey) ?? []), draft]);
      if (!worktreeGroup) rootDrafts.push({ draft, projectId: section.project.id });
    }
    return { byGroupKey, rootDrafts };
  }, sameData);
  const removingWorktreePaths = useHook(() => useRemovingWorktreePaths());
  let lastWorkKeys: readonly string[] = [];
  const candidates = memo(() => {
    const collection = input.collection();
    const sections = listedSections();
    const showPinned = sections.some((section) => section.kind === "pinned");
    const showWork = sections.some((section) => section.kind === "work");
    const customTime = sections.some((section) => section.kind === "custom" && section.section.grouping === "time");
    const customPins = sections.some((section) => section.kind === "custom" && section.section.grouping === "time" && section.section.filter.pins.length > 0);
    const index = workIndex();
    const showSubagents = input.showSubagentSessions();
    const sessionRef = (session: Session): SidebarWorkRef => {
      const chat = isNativeChatDirectory(session.directory);
      const ref = chat ? undefined : index.bySessionId.get(session.id);
      return ref?.kind === "session" && ref.rootSessionId === session.id
        ? ref
        : { kind: "session", key: `session:${session.id}`, projectId: chat ? null : input.sessionOwners().get(session.id)?.projectId ?? null, rootSessionId: session.id, chat };
    };
    const isPinnedRoot = (session: Session): boolean => (
      !session.time?.archived && listedAsRoot(session, collection.nestedSessionIds, showSubagents)
      && isSessionPinned(input.pinnedSessionIds(), session.directory, session.id)
    );
    const pinnedSessions = showPinned ? collection.orderedSessions.filter((session) => {
      if (!isPinnedRoot(session)) return false;
      const pinList = getSessionPinList(session);
      return pinList === DEFAULT_PIN_LIST || (pinList === null && !isNativeChatDirectory(session.directory));
    }) : [];
    const pinnedWorktrees = showPinned
      ? index.groupWorks
        .filter((ref) => ref.group.worktree?.pinnedAt !== undefined && (ref.group.worktree.pinList ?? DEFAULT_PIN_LIST) === DEFAULT_PIN_LIST)
        .sort((left, right) => (right.group.worktree?.pinnedAt ?? 0) - (left.group.worktree?.pinnedAt ?? 0))
      : [];
    const work = showWork
      ? orderInWorkWorks(collection.getTimeOrderedSessions(), index, sessionRootIndex(), isNativeChatDirectory)
        .filter((ref) => display().pinnedInWork || !isPinnedWork(ref))
      : [];
    const placement = draftPlacement();
    const draftDirectory = openDraftDirectory();
    const draftSpaceId = openDraftSpaceId();
    const begun = showWork
      ? index.groupWorks.filter((ref) => ref.group.sessions.length === 0 && (display().pinnedInWork || !isPinnedWork(ref)) && !work.some((entry) => entry.key === ref.key) && (
        placement.byGroupKey.has(ref.key)
        || Boolean(draftDirectory && isPathWithinProject(draftDirectory, normalizePath(ref.group.directory ?? null)))
        || Boolean(draftSpaceId && ref.group.space?.id === draftSpaceId)
      ))
      : [];
    const listed = [...begun, ...work];
    const removing = removingWorktreePaths();
    if (showWork && removing.size > 0) {
      const listedKeys = new Set(listed.map((ref) => ref.key));
      lastWorkKeys.forEach((key, position) => {
        if (listedKeys.has(key)) return;
        const ref = index.groupWorks.find((entry) => entry.key === key);
        const path = normalizePath(ref?.group.directory ?? null);
        if (ref && path && removing.has(path)) listed.splice(Math.min(position, listed.length), 0, ref);
      });
    }
    lastWorkKeys = listed.map((ref) => ref.key);
    const pinned = [...pinnedSessions.map(sessionRef), ...pinnedWorktrees];
    const none: SidebarWorkRef[] = [];
    if (!customTime) return { pinned, work: listed, all: none };
    const all = orderSidebarWorks(collection.getTimeOrderedSessions(), index, (session) => (
      !session.time?.archived && !collection.goneArchivedIds.has(session.id)
      && (!isNativeChatDirectory(session.directory) || (customPins && isPinnedRoot(session))
        || (sectionsView().focus !== null && listedAsRoot(session, collection.nestedSessionIds, showSubagents)))
    ), worktreeArchive().anchors, (session) => isNativeChatDirectory(session.directory) ? sessionRef(session) : undefined);
    const seen = new Set(all.map((ref) => ref.key));
    const unstarted = index.groupWorks.filter((ref) => !seen.has(ref.key));
    const leads = (ref: SidebarWorkRef): boolean => ref.kind === "group" && Boolean(ref.group.space && input.remote().liveSpaceIds.has(ref.group.space.id));
    return { pinned, work: listed, all: [...unstarted.filter(leads), ...all, ...unstarted.filter((ref) => !leads(ref))] };
  }, sameData);

  const workSessions = memo(() => selectInWorkSessions(candidates().work, input.collection().orderedSessions, workIndex(), sessionRootIndex(), isNativeChatDirectory));

  const customTimeSections = () => listedSections().flatMap((section) => (
    section.kind === "custom" && section.section.grouping === "time" ? [section.section] : []
  ));
  const liveFacts = useHook(() => useSidebarLiveFacts(customTimeSections().some((section) => sidebarSectionReadsLiveState(section.filter))));
  const planProjects = memo(() => input.projects().map((project) => ({ id: project.id, path: project.normalizedPath })));
  const plans = useHook(() => useSidebarSectionPlans(input.isVisible(), listedSections(), planProjects()));
  const clock = signal(readSidebarClock(null));
  const activityFilters = () => customTimeSections().some((section) => sidebarSectionReadsActivity(section.filter));
  effect(() => {
    if (!input.timeGrouping() && !activityFilters()) return;
    clock.update((current) => readSidebarClock(current));
    const timer = setInterval(() => clock.update((current) => readSidebarClock(current)), 60_000);
    return () => clearInterval(timer);
  });
  const folderByMember = memo(() => buildFolderMembershipIndex(input.projects(), input.foldersMap(), input.remote().machineWorks.worksByProject));
  const membership = memo(() => {
    const collection = input.collection();
    const context = {
      sessionById: collection.sessionById, childrenMap: collection.childrenMap, runKeyBySessionId: input.runKeyBySessionId(),
      live: liveFacts(), ...plans(), folderByMember: folderByMember(), doneHintEnabled: work().doneHint,
    };
    const factsByKey = new Map<string, SidebarWorkFacts>();
    const directoryByProject = new Map(input.projects().map((project) => [project.id, project.normalizedPath]));
    return resolveComputersMembership({
      sections: visibleSections(),
      computers: computers(),
      candidates: candidates(),
      isPinned: isPinnedWork,
      computerOf: (ref) => nodeIdOfLocation(ref.projectId ? directoryByProject.get(ref.projectId)
        : ref.kind === "session" ? collection.sessionById.get(ref.rootSessionId)?.directory : null),
      projectIds: new Set(input.projectSections().map((section) => section.project.id)),
      factsOf: (ref) => {
        const cached = factsByKey.get(ref.key);
        if (cached) return cached;
        const facts = buildSidebarWorkFacts(ref, context);
        factsByKey.set(ref.key, facts);
        return facts;
      },
      now: Math.max(activityFilters() ? clock().hourStart : 0, Date.now()),
    });
  });

  const zoneItems = (zone: readonly Session[]) => {
    if (zone.length === 0) return [];
    const { childrenMap } = input.collection();
    const locations = resolveSidebarSessionLocations({
      sessions: zone.filter((session) => !isNativeChatDirectory(session.directory)),
      projects: input.projects(),
      ownerBySessionId: input.sessionOwners(),
      availableWorktreesByProject: input.worktreesByProject(),
      gitBranches: input.branches(),
      homeDirectory: input.homeDirectory(),
      rootBranchByProjectId: input.projectRootBranches(),
      hideBranchMatchingProjectLabel: false,
      spaceLabelById: input.remote().spaceLabelById,
      machineNameById: input.remote().machineNames,
    });
    return deriveTimelineActivityItems({
      sessions: zone,
      getSessionLocation: (sessionId) => locations.get(sessionId) ?? null,
      getSessionNode: (session) => ({ ...buildActiveSessionNode(childrenMap, session), worktree: locations.get(session.id)?.worktree ?? null }),
    });
  };
  const rootsOf = (refs: readonly SidebarWorkRef[]): Session[] => refs.flatMap((ref) => {
    if (ref.kind !== "session") return [];
    const session = input.collection().sessionById.get(ref.rootSessionId);
    return session ? [session] : [];
  });
  const toWorkEntries = (refs: readonly SidebarWorkRef[]): readonly SessionSidebarWorkEntry[] => {
    if (refs.length === 0) return NO_ENTRIES;
    const itemById = new Map(zoneItems(rootsOf(refs)).map((item) => [item.node.session.id, item]));
    return refs.flatMap((ref): SessionSidebarWorkEntry[] => {
      if (ref.kind === "group") return [{ kind: "group", groupKey: ref.key, projectId: ref.projectId, group: ref.group }];
      const item = itemById.get(ref.rootSessionId);
      return item ? [{ kind: "session", item }] : [];
    });
  };

  const pinnedItems = memo(() => zoneItems(rootsOf(membership().pinned)));
  const pinnedWorktrees = memo(() => toWorkEntries(membership().pinned.filter((ref) => ref.kind === "group")));
  const workEntries = memo(() => toWorkEntries(membership().work));
  const customEntries = memo(() => new Map([...membership().custom].map(([id, refs]) => [id, toWorkEntries(refs)] as const)));

  const timeEntries = memo((): readonly SessionSidebarTimelineEntry[] | null => {
    if (!input.timeGrouping()) return null;
    const { claimedKeys, claimedProjectIds, work } = membership();
    const listedKeys = new Set([...claimedKeys, ...work.flatMap((ref) => (isPinnedWork(ref) ? [] : [ref.key]))]);
    const inClaimedProject = (projectId: string | null): boolean => projectId !== null && claimedProjectIds.has(projectId);
    const collection = input.collection();
    return buildTimelineEntries({
      orderedSessions: collection.orderedSessions,
      workIndex: workIndex(),
      archive: worktreeArchive(),
      include: (session) => !session.time?.archived && !isNativeChatDirectory(session.directory),
      isExcluded: (ref) => listedKeys.has(ref.key) || inClaimedProject(ref.projectId) || isFiledInFolder(ref, folderByMember()),
      isLiveSpace: (ref) => ref.kind === "group" && Boolean(ref.group.space && input.remote().liveSpaceIds.has(ref.group.space.id)),
      orderValueOf: (session) => getSessionLifecycleOrderValue(session, collection.sessionOrderRanks),
      isPinned: (session) => isSessionPinned(input.pinnedSessionIds(), session.directory, session.id),
      rootDrafts: draftPlacement().rootDrafts.filter(({ projectId }) => !inClaimedProject(projectId)),
      toWorkEntries,
    });
  });

  const moved = memo(() => {
    const sessionIds = new Set<string>();
    const groupKeys = new Set<string>();
    const { claimedKeys } = membership();
    for (const ref of [...candidates().pinned, ...candidates().work, ...candidates().all]) {
      if (!claimedKeys.has(ref.key)) continue;
      if (ref.kind === "session") sessionIds.add(ref.rootSessionId);
      else groupKeys.add(ref.key);
    }
    return { sessionIds: sessionIds.size > 0 ? sessionIds : NO_IDS, groupKeys: groupKeys.size > 0 ? groupKeys : NO_IDS };
  });

  const blocks = memo((): readonly SessionSidebarBlock[] => buildSidebarBlocks({
    sections: visibleSections(),
    computers: computers(),
    membership: membership(),
    entriesById: customEntries(),
    pages: pages().map((page) => ({ id: page.id, open: page.open })),
    focusPending: focusPending(),
    names: {
      hub: input.remote().machineSidebars[0]?.hubName || t("chat.chatInput.machines.thisComputer"),
      machine: t("sessions.sidebar.grouping.machineUnnamed"),
      pinned: t(ACTIVITY_TITLE_KEY.pinned),
      work: t(ACTIVITY_TITLE_KEY.work),
      projects: t(ACTIVITY_TITLE_KEY.timeline),
    },
  }));

  const pageById = memo((): ReadonlyMap<string, SidebarPage> => new Map(pages().map((page) => [page.id, page])));
  const showChats = () => display().showChatsSection;

  return {
    draftMatchCount: () => {
      const draft = sectionsView().draft;
      if (!draft) return null;
      const groups = draft.grouping === "project" ? membership().projectGroups : membership().custom;
      return groups.get(draft.id)?.length ?? 0;
    },
    projectGroups: () => membership().projectGroups,
    timeEntries,
    draftsByGroupKey: () => draftPlacement().byGroupKey,
    worktreeArchiveAnchors: () => worktreeArchive().anchors,
    timelineTodayStart: () => input.timeGrouping() ? clock().dayStart : 0,
    blocks, pageById, pinnedItems, pinnedWorktrees, workEntries, workSessions, moved, customEntries, folderByMember,
    groupWorks: () => workIndex().groupWorks,
    chatGroup: () => showChats() ? chatGroup() : null,
    detailedZoneRows: () => display().detailedZoneRows,
    liveSectionKeys: memo((): ReadonlySet<string> => new Set(customTimeSections().flatMap((section) => (
      sidebarSectionReadsLiveState(section.filter) || sidebarSectionReadsPlans(section.filter) ? [sidebarSectionActivityKey(section.id)] : []
    )))),
    savedSectionIds: memo((): ReadonlySet<string> => new Set(display().sections.map((entry) => entry.id))),
  };
}

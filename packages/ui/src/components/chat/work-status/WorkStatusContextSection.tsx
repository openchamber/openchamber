import React from 'react';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/icon/Icon';
import { selectModelSkillIds, selectSkillPoliciesForDirectory, selectSkillsForDirectory, useSkillsStore } from '@/stores/useSkillsStore';
import { findIntegrationPolicy, matchesWildcard } from '@/lib/opencode/projection';
import { useMcpStore } from '@/stores/useMcpStore';
import { useSession, useSessionMessagesSelector } from '@/sync/sync-context';
import type { State } from '@/sync/types';
import type { Message } from '@/lib/opencode/model';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { resolveLoadedSkillTarget, sameLoadedSkills, selectLoadedSkills, type LoadedSkill } from './loadedSkills';
import { openSkillSettings } from '@/components/sections/skills/openSkillSettings';
import { getDistinctLinkedIssues, getLinkedSidebarChanges, getLinkedSidebarIssues, getRepositoryThreadRef, isLinkedChange, type LinkedIssue, type RepositoryThreadRef } from '@/lib/linkedIssues';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { formatChangeRequestReference } from '@/lib/source-control/providers/terminology';
import type { ChangeRequestTerm } from '@/lib/source-control/providers/descriptor';
import { useFreshestSourceControlVisualSummaryForBranch, type PrVisualSummary } from '@/stores/useGitHubPrStatusStore';
import { useEffectiveGitDirectory, useGitStore } from '@/stores/useGitStore';
import { useTrackedIssueStates, useTrackedPullVisualSummaries, useTrackedWorkItemStates } from '@/stores/useTrackedItemsStore';
import { useTrackedItems } from '@/lib/trackedItems/interest';
import { linkedWorkItem, repositoryThread } from '@/lib/trackedItems/fromLinks';
import { trackerPresentation } from '@/lib/trackers/presentation';
import { useTrackerDescriptors } from '@/lib/trackers/registry';
import { getPrStatusLabel } from '@/components/session/sidebar/prStatusLabel';
import { getIssueStateLook, getTrackerItemStateLook } from '@/components/session/sidebar/sessions/sessionPrSummaries';
import type { SessionKnowledgeSummary } from '@/lib/sessionKnowledgeApi';
import { useSessionKnowledge } from '@/hooks/useSessionKnowledge';
import { loadSessionKnowledge, writeSessionKnowledgePin } from '@/stores/useSessionKnowledgeStore';
import * as sessionActions from '@/sync/session-actions';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useAgentMemoryStore } from '@/stores/useAgentMemoryStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { resolveProjectContextId, type ProjectPlanLink, type ProjectRef } from '@/lib/projectContextApi';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useOutsideRepository } from '@/components/sourceBoard/useOutsideRepository';
import { useOpenTrackerItem } from '@/components/sourceBoard/openTrackerItem';
import { CopyLinkedReferenceButton } from './CopyLinkedReferenceButton';
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusRowFold, WorkStatusValue } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { resolveDraftPinnedKnowledge } from './draftKnowledge';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { refTintStyle } from '@/lib/source-control/prVisualState';
import { cn } from '@/lib/utils';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { useProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { observeProjectContext } from '@/lib/projectContextSync';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { useUIStore } from '@/stores/useUIStore';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { useSessionImages } from '@/hooks/useSessionImages';
import { WorkStatusImages } from './WorkStatusImages';

const LINKED_LIMIT = 3;
const EMPTY_PLANS: ProjectPlanLink[] = [];
const NO_KNOWLEDGE: SessionKnowledgeSummary = { notes: [], plans: [], memory: { global: 0, project: 0 } };

const selectSessionLoadedSkills = (messages: Message[], state: State): LoadedSkill[] => selectLoadedSkills(messages, state.part);

const useSessionLinkedPlans = (sessionId: string | null, projectRef: ProjectRef | null): ProjectPlanLink[] => {
  const contextId = projectRef ? resolveProjectContextId(projectRef) : null;
  const plans = useProjectContextStore((state) => (contextId ? state.entries[contextId]?.plans : undefined) ?? EMPTY_PLANS);
  const projectId = projectRef?.id;
  const projectPath = projectRef?.path;
  React.useEffect(() => {
    if (!sessionId || !projectId || !projectPath) return;
    const project = { id: projectId, path: projectPath };
    return observeProjectContext(project, () => runBackgroundNetworkTask(
      () => useProjectContextStore.getState().load(project, { force: true }),
    ));
  }, [projectId, projectPath, sessionId]);
  return React.useMemo(
    () => (sessionId ? plans.filter((plan) => plan.session?.sessionId === sessionId) : EMPTY_PLANS),
    [plans, sessionId],
  );
};


type Props = {
  sessionId: string | null;
  directory: string | null;
  visible?: boolean;
};

const LinkedReference: React.FC<{ reference: string; status?: string | null; url: string; directory: string | null }> = ({ reference, status, url, directory }) => {
  const repository = useOutsideRepository(url, directory);
  return <>{[reference, repository, status].filter(Boolean).join(' · ')}</>;
};

export const WorkStatusContextSection: React.FC<Props> = ({ sessionId, directory, visible = true }) => {
  const { t } = useI18n();

  const session = useSession(sessionId ?? '', directory ?? undefined);
  const newSessionDraft = useSessionUIStore((state) => state.newSessionDraft);
  const setDraftProjectContextPin = useSessionUIStore((state) => state.setDraftProjectContextPin);
  const availableWorktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const projects = useProjectsStore((state) => state.projects);
  const isDraft = sessionId === null && newSessionDraft.open;
  const modelSkillIds = useSkillsStore((state) => selectModelSkillIds(state, directory));
  const ignoreCase = useSkillsStore((state) => state.skillRulesIgnoreCase);
  const policies = useSkillsStore((state) => selectSkillPoliciesForDirectory(state, directory));
  const agentPermissions = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory)
    .find((agent) => agent.name === (session?.agent ?? state.currentAgentName))?.permissions);
  const skills = React.useMemo(() => {
    const rules = [...(agentPermissions ?? []), ...(session?.permissions ?? [])]
      .filter((rule) => matchesWildcard('skill', rule.action, ignoreCase)).reverse();
    return modelSkillIds.filter((id) => findIntegrationPolicy(policies ?? [], `skill:${id}`, ignoreCase)?.effect !== 'deny'
      && rules.find((rule) => matchesWildcard(id, rule.resource, ignoreCase))?.effect !== 'deny');
  }, [agentPermissions, ignoreCase, modelSkillIds, policies, session?.permissions]);
  const installedSkills = useSkillsStore((state) => selectSkillsForDirectory(state, directory));
  const loadedSkills = useSessionMessagesSelector(sessionId ?? '', directory ?? undefined, selectSessionLoadedSkills, sameLoadedSkills, true);
  const mcpStatus = useMcpStore(
    React.useCallback((state) => state.getStatusForDirectory(directory), [directory]),
  );

  const loadSkills = useSkillsStore((state) => state.loadSkills);
  const isConnected = useConfigStore((state) => state.isConnected);
  React.useEffect(() => {
    void loadSkills(directory);
  }, [directory, isConnected, loadSkills]);

  const contextEntries = useProjectContextStore((state) => state.entries);
  const loadProjectContext = useProjectContextStore((state) => state.load);
  const memoryRevision = useAgentMemoryStore((state) => state.storedRevision);
  const readMemoryRevisionRef = React.useRef(memoryRevision);

  const draftProject = React.useMemo(() => {
    if (!isDraft) return null;
    const selected = newSessionDraft.selectedProjectId
      ? projects.find((project) => project.id === newSessionDraft.selectedProjectId) ?? null
      : null;
    return selected ?? resolveProjectForSessionDirectory(
      projects,
      availableWorktreesByProject,
      newSessionDraft.directoryOverride ?? directory,
    );
  }, [availableWorktreesByProject, directory, isDraft, newSessionDraft.directoryOverride, newSessionDraft.selectedProjectId, projects]);

  const draftContextEntry = draftProject
    ? contextEntries[resolveProjectContextId({ id: draftProject.id, path: draftProject.path })]
    : undefined;

  React.useEffect(() => {
    if (!isDraft || !draftProject) return;
    void loadProjectContext({ id: draftProject.id, path: draftProject.path });
  }, [draftProject, isDraft, loadProjectContext]);

  const projectRef = useProjectContextOwner(directory);
  const knowledgeEntry = useSessionKnowledge(directory, sessionId, { project: sessionId ? projectRef : null }).entry;
  const knowledge = knowledgeEntry?.summary ?? NO_KNOWLEDGE;
  const knowledgePending = Boolean(sessionId && directory) && !knowledgeEntry?.summary && knowledgeEntry?.status !== 'failed';
  React.useEffect(() => {
    const memoryChanged = readMemoryRevisionRef.current !== memoryRevision;
    readMemoryRevisionRef.current = memoryRevision;
    void loadSessionKnowledge(directory, sessionId, { force: memoryChanged });
  }, [directory, sessionId, memoryRevision]);

  const visibleKnowledge = React.useMemo<SessionKnowledgeSummary>(() => {
    if (!isDraft) return knowledge;
    const pinned = resolveDraftPinnedKnowledge(
      draftContextEntry?.notes ?? [],
      draftContextEntry?.plans ?? [],
      newSessionDraft.projectContextPins ?? { notes: [], plans: [] },
    );
    return { ...knowledge, ...pinned };
  }, [draftContextEntry?.notes, draftContextEntry?.plans, isDraft, knowledge, newSessionDraft.projectContextPins]);

  const unpinNote = React.useCallback((noteId: string) => {
    if (isDraft) {
      setDraftProjectContextPin('note', noteId, false);
      return;
    }
    if (!directory || !sessionId) return;
    void writeSessionKnowledgePin(directory, sessionId, 'note', noteId, false);
  }, [directory, isDraft, sessionId, setDraftProjectContextPin]);
  const unpinPlan = React.useCallback((planId: string) => {
    if (isDraft) {
      setDraftProjectContextPin('plan', planId, false);
      return;
    }
    if (!directory || !sessionId) return;
    void writeSessionKnowledgePin(directory, sessionId, 'plan', planId, false);
  }, [directory, isDraft, sessionId, setDraftProjectContextPin]);

  const unlinkLinkedThread = React.useCallback((issue: LinkedIssue) => {
    if (!directory || !sessionId) return;
    void sessionActions.setLinkedIssue(sessionId, directory, issue, false).catch(() => {
      toast.error(t('chat.workStatus.linkedIssues.unlinkFailed'));
    });
  }, [directory, sessionId, t]);

  const linkedPlans = useSessionLinkedPlans(sessionId, projectRef);
  const linkedPlanIds = React.useMemo(() => new Set(linkedPlans.map((plan) => plan.id)), [linkedPlans]);
  const pinnedPlanIds = React.useMemo(() => new Set(visibleKnowledge.plans.map((plan) => plan.id)), [visibleKnowledge.plans]);
  const pinnedOnlyPlans = visibleKnowledge.plans.filter((plan) => !linkedPlanIds.has(plan.id));
  const mobile = useMobileAppActions();
  const openProjectKnowledgePlan = useUIStore((state) => state.openProjectKnowledgePlan);
  const openLinkedPlan = (plan: ProjectPlanLink) => {
    if (!projectRef || !directory) return;
    if (mobile) mobile.openPlan({ id: plan.id, title: plan.title, projectRef });
    else openProjectKnowledgePlan(directory, resolveProjectContextId(projectRef), plan.id);
  };

  const runtimeApis = React.useContext(RuntimeAPIContext);
  const leaveWorkStatus = useLeaveWorkStatus();
  const openLoadedSkill = (skill: LoadedSkill) => {
    const target = resolveLoadedSkillTarget(skill, installedSkills, directory);
    if (target.kind === 'settings') {
      openSkillSettings(target.name, directory);
      leaveWorkStatus?.();
      return;
    }
    const ui = useUIStore.getState();
    if (runtimeApis?.editor) {
      void runtimeApis.editor.openFile(target.path);
      return;
    }
    if (!directory) return;
    ui.openContextFile(directory, target.path);
    mobile?.openFiles();
  };

  const memoryCount = visibleKnowledge.memory.global + visibleKnowledge.memory.project;
  const pinnedCount = visibleKnowledge.notes.length + visibleKnowledge.plans.length;

  const urlMatcher = useRepositoryUrlMatcher();
  const linked = React.useMemo(() => getDistinctLinkedIssues(session, urlMatcher), [session, urlMatcher]);
  const repositoryChanges = React.useMemo(
    () => getLinkedSidebarChanges(session, urlMatcher).flatMap((change) => (
      change.repository ? [{ ref: change.repository, item: repositoryThread('pull', change.repository), url: change.url, title: change.title }] : []
    )),
    [session, urlMatcher],
  );
  const linkedSidebarIssues = React.useMemo(() => getLinkedSidebarIssues(session, urlMatcher), [session, urlMatcher]);
  const repositoryIssueRefs = React.useMemo(
    () => linkedSidebarIssues.flatMap((issue) => (issue.source === 'repository' ? [issue.ref] : [])),
    [linkedSidebarIssues],
  );
  const repositoryIssueItems = React.useMemo(() => repositoryIssueRefs.map((ref) => repositoryThread(ref.thread, ref)), [repositoryIssueRefs]);
  const linkedTrackerEntries = React.useMemo(
    () => linkedSidebarIssues.flatMap((issue) => (issue.source === 'tracker'
      ? [{ key: issue.key, identifier: issue.identifier, item: linkedWorkItem(issue) }]
      : [])),
    [linkedSidebarIssues],
  );
  const linkedWorkItems = React.useMemo(() => linkedTrackerEntries.map((entry) => entry.item), [linkedTrackerEntries]);
  const trackedItems = React.useMemo(() => [
    ...repositoryChanges.map((link) => link.item),
    ...repositoryIssueItems,
    ...linkedWorkItems,
  ], [linkedWorkItems, repositoryChanges, repositoryIssueItems]);
  useTrackedItems(trackedItems);
  const changeSummaries = useTrackedPullVisualSummaries(repositoryChanges);
  const repositoryIssueStates = useTrackedIssueStates(repositoryIssueItems);
  const linkedWorkItemStates = useTrackedWorkItemStates(linkedWorkItems);
  const gitDirectory = useEffectiveGitDirectory(directory);
  const branch = useGitStore(React.useCallback(
    (state) => (gitDirectory ? state.directories.get(gitDirectory)?.status?.current?.trim() || null : null),
    [gitDirectory],
  ));
  const branchPrSummary = useFreshestSourceControlVisualSummaryForBranch(gitDirectory, branch);
  const liveLookById = React.useMemo(() => {
    const looks = new Map<string, { color: string; reference: string; status: string | null }>();
    const changeLook = (summary: PrVisualSummary, ref: RepositoryThreadRef) => {
      const descriptor = urlMatcher.descriptorOf(ref.provider);
      const reference = formatChangeRequestReference(descriptor, ref.number);
      const label = getPrStatusLabel(summary, descriptor.terminology.changeRequest, t);
      return { color: `var(--pr-${summary.visualState})`, reference, status: label };
    };
    repositoryChanges.forEach(({ ref }, index) => {
      const summary = changeSummaries[index];
      if (summary) looks.set(ref.key, changeLook(summary, ref));
    });
    repositoryIssueRefs.forEach((ref, index) => {
      const state = repositoryIssueStates[index];
      if (!state) return;
      const look = getIssueStateLook(state.state);
      const identifier = `${urlMatcher.descriptorOf(ref.provider).terminology.issuePrefix}${ref.number}`;
      looks.set(ref.key, { color: look.color, reference: identifier, status: t(look.statusKey) });
    });
    linkedTrackerEntries.forEach(({ key, identifier }, index) => {
      const state = linkedWorkItemStates[index];
      if (!state) return;
      looks.set(key.toLowerCase(), {
        color: getTrackerItemStateLook(state.state.category).color,
        reference: identifier,
        status: state.state.name,
      });
    });
    if (branchPrSummary?.repo) {
      const owner = branchPrSummary.repo.owner.toLowerCase();
      const repo = branchPrSummary.repo.repo.toLowerCase();
      const match = repositoryChanges.find(({ ref }) => (
        ref.provider === branchPrSummary.provider && ref.number === branchPrSummary.number
        && ref.owner.toLowerCase() === owner && ref.repo.toLowerCase() === repo
      ));
      if (match) looks.set(match.ref.key, changeLook(branchPrSummary, match.ref));
    }
    return looks;
  }, [branchPrSummary, changeSummaries, linkedTrackerEntries, linkedWorkItemStates, repositoryChanges, repositoryIssueRefs, repositoryIssueStates, t, urlMatcher]);
  const openTrackerItem = useOpenTrackerItem();
  const trackerDescriptors = useTrackerDescriptors();
  const mcpCount = React.useMemo(
    () => Object.values(mcpStatus ?? {}).filter((entry) => entry?.status.status === 'connected').length,
    [mcpStatus],
  );

  const hasSources = linked.length > 0 || linkedPlans.length > 0 || loadedSkills.length > 0 || skills.length > 0 || mcpCount > 0 || pinnedCount > 0 || memoryCount > 0;
  const contextOpen = useUIStore((state) => state.workStatusExpandedSections['context-sources'] === true);
  const galleryWanted = visible && (contextOpen || !hasSources);
  const gallery = useSessionImages(sessionId, directory, galleryWanted, contextOpen, session?.revert?.messageID);
  const pending = knowledgePending || (galleryWanted && Boolean(sessionId && directory) && !gallery.known);
  const [shownBefore, setShownBefore] = React.useState(false);
  const present = hasSources || gallery.count > 0 || (pending && shownBefore);
  if (present !== shownBefore) setShownBefore(present);
  useReportWorkStatusPresence('context-sources', present);

  if (!present) {
    return null;
  }

  const linkedChanges = linked.filter(isLinkedChange);
  const prCount = linkedChanges.length;
  const changeTerms = new Set(linkedChanges.map((entry) => {
    const ref = getRepositoryThreadRef(entry, urlMatcher);
    return ref ? urlMatcher.descriptorOf(ref.provider).terminology.changeRequest : 'pullRequest';
  }));
  const changeTerm: ChangeRequestTerm = changeTerms.size === 1 ? [...changeTerms][0] : 'pullRequest';
  const issueCount = linked.length - prCount;
  const summaryParts: string[] = [];
  if (linkedPlans.length > 0) {
    summaryParts.push(linkedPlans.length === 1
      ? t('chat.workStatus.breakdown.planCountSingle', { count: linkedPlans.length })
      : t('chat.workStatus.breakdown.planCountPlural', { count: linkedPlans.length }));
  }
  if (issueCount > 0) {
    summaryParts.push(issueCount === 1
      ? t('chat.workStatus.breakdown.issueCountSingle', { count: issueCount })
      : t('chat.workStatus.breakdown.issueCountPlural', { count: issueCount }));
  }
  if (prCount > 0) {
    summaryParts.push(prCount === 1
      ? t(changeRequestCopy('chat.workStatus.breakdown.prCountSingle', changeTerm), { count: prCount })
      : t(changeRequestCopy('chat.workStatus.breakdown.prCountPlural', changeTerm), { count: prCount }));
  }
  if (summaryParts.length === 0 && pinnedCount > 0) {
    summaryParts.push(pinnedCount === 1
      ? t('chat.workStatus.breakdown.pinnedKnowledgeSingle', { count: pinnedCount })
      : t('chat.workStatus.breakdown.pinnedKnowledgePlural', { count: pinnedCount }));
  }
  const ambientSummary = summaryParts.length === 0;
  if (ambientSummary) {
    if (skills.length > 0) {
      summaryParts.push(skills.length === 1
        ? t('chat.workStatus.breakdown.skillCountSingle', { count: skills.length })
        : t('chat.workStatus.breakdown.skillCountPlural', { count: skills.length }));
    }
    if (mcpCount > 0) {
      summaryParts.push(mcpCount === 1
        ? t('chat.workStatus.breakdown.mcpCountSingle', { count: mcpCount })
        : t('chat.workStatus.breakdown.mcpCountPlural', { count: mcpCount }));
    }
  }

  const ambientCounts = [
    memoryCount > 0 ? t(memoryCount === 1 ? 'chat.workStatus.breakdown.memoryCountSingle' : 'chat.workStatus.breakdown.memoryCountPlural', { count: memoryCount }) : null,
    skills.length > 0 ? t(skills.length === 1 ? 'chat.workStatus.breakdown.skillCountSingle' : 'chat.workStatus.breakdown.skillCountPlural', { count: skills.length }) : null,
    mcpCount > 0 ? t(mcpCount === 1 ? 'chat.workStatus.breakdown.mcpCountSingle' : 'chat.workStatus.breakdown.mcpCountPlural', { count: mcpCount }) : null,
  ].filter((part): part is string => part !== null);

  const liveLookOf = (entry: (typeof linked)[number]) => {
    if (entry.kind === 'tracker') return liveLookById.get(entry.id.toLowerCase());
    const ref = getRepositoryThreadRef(entry, urlMatcher);
    return ref ? liveLookById.get(ref.key) : undefined;
  };
  const renderedIdentifier = (entry: (typeof linked)[number]) => {
    const ref = getRepositoryThreadRef(entry, urlMatcher);
    if (ref) {
      const descriptor = urlMatcher.descriptorOf(ref.provider);
      return ref.thread === 'pull' ? formatChangeRequestReference(descriptor, ref.number) : `${descriptor.terminology.issuePrefix}${ref.number}`;
    }
    return entry.kind === 'tracker' || entry.kind === 'guest' || entry.kind === 'external' ? entry.identifier : `#${entry.number}`;
  };
  const openLinkedAriaLabel = (entry: Extract<(typeof linked)[number], { kind: 'issue' | 'pull' }>) => {
    const ref = getRepositoryThreadRef(entry, urlMatcher);
    return ref
      ? t('chat.workStatus.linkedIssues.openOnProvider', { reference: renderedIdentifier(entry), provider: urlMatcher.descriptorOf(ref.provider).label })
      : t('chat.workStatus.linkedIssues.openGuest', { id: renderedIdentifier(entry) });
  };
  const trackerNameOf = (provider: string) => trackerDescriptors.find((descriptor) => descriptor.id === provider)?.name ?? provider;
  const renderLinkedIcon = (entry: (typeof linked)[number]) => {
    const color = liveLookOf(entry)?.color;
    return (
      <Icon
        name={isLinkedChange(entry) ? 'git-pull-request' : entry.kind === 'tracker' ? trackerPresentation(entry.provider).icon : 'record-circle'}
        className={cn('size-[0.8125rem] shrink-0', color ? 'oc-ref-tint' : 'text-muted-foreground')}
        style={color ? refTintStyle(color) : undefined}
      />
    );
  };
  const renderLinkedLabel = (entry: (typeof linked)[number]) => {
    const look = liveLookOf(entry);
    const identifier = renderedIdentifier(entry);
    return (
      <>
        <span className={cn('tabular-nums', look && 'oc-ref-tint')} style={look ? refTintStyle(look.color) : undefined}>
          <LinkedReference reference={look?.reference ?? identifier} status={look?.status} url={entry.url} directory={directory} />
        </span>
        {entry.title ? <> · <span dir="auto">{entry.title}</span></> : null}
      </>
    );
  };

  const renderUnpinButton = (unpin: () => void) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="pointer-events-auto inline-flex shrink-0">
          <button
            type="button"
            disabled={!isDraft && (!sessionId || !directory)}
            aria-label={t('chat.workStatus.breakdown.unpin')}
            onClick={(event) => {
              event.stopPropagation();
              unpin();
            }}
            className="-m-0.5 shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
          >
            <Icon name="pushpin-2-fill" className="size-[0.8125rem]" style={{ color: 'var(--primary)' }} />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>{t('chat.workStatus.breakdown.unpin')}</TooltipContent>
    </Tooltip>
  );

  return (
    <WorkStatusCollapsibleSection
      id="context-sources"
      title={t('chat.workStatus.section.contextBreakdown')}
      icon="stack"
      summary={ambientSummary && contextOpen ? undefined : summaryParts.join(' · ')}
      hold={pending}
    >
      {visible && sessionId && directory && gallery.count > 0 ? (
        <WorkStatusImages key={gallery.owner} sessionId={sessionId} directory={directory} gallery={gallery} />
      ) : null}
      <WorkStatusRowFold
        resetKey={sessionId}
        limit={LINKED_LIMIT}
        rows={[
          ...linkedPlans.map((plan) => (
            <WorkStatusRow
              key={`plan:${plan.id}`}
              muted
              leading={pinnedPlanIds.has(plan.id)
                ? renderUnpinButton(() => unpinPlan(plan.id))
                : <Icon name="file-text" className="size-[0.8125rem] shrink-0 text-muted-foreground" />}
              label={<span dir="auto">{plan.title}</span>}
              tooltip={plan.title}
              onClick={projectRef && directory ? () => {
                openLinkedPlan(plan);
                leaveWorkStatus?.();
              } : undefined}
              ariaLabel={t('chat.workStatus.linkedPlans.open', { title: plan.title })}
              value={plan.progress ? (
                plan.progress.done >= plan.progress.total
                  ? <WorkStatusValue tone="success">{t('rightSidebar.contextNotesTodo.plans.progress.done')}</WorkStatusValue>
                  : <WorkStatusValue tone="muted">{`${plan.progress.done}/${plan.progress.total}`}</WorkStatusValue>
              ) : <WorkStatusValue tone="muted">{t('chat.workStatus.breakdown.pinnedPlan')}</WorkStatusValue>}
            />
          )),

          ...linked.map((entry) => (
            <WorkStatusRow
              key={entry.id}
              leading={renderLinkedIcon(entry)}
              label={renderLinkedLabel(entry)}
              tooltip={entry.title ? renderLinkedLabel(entry) : undefined}
              muted
              onClick={(event) => {
                if (openTrackerItem(entry.url, directory, event) !== 'guest-panel') leaveWorkStatus?.();
              }}
              className="group/linked hover:[&_.truncate]:[mask-image:linear-gradient(to_right,black_calc(100%-1.75rem),transparent_calc(100%-0.75rem))] has-[:focus-visible]:[&_.truncate]:[mask-image:linear-gradient(to_right,black_calc(100%-1.75rem),transparent_calc(100%-0.75rem))] rtl:hover:[&_.truncate]:[mask-image:linear-gradient(to_left,black_calc(100%-1.75rem),transparent_calc(100%-0.75rem))] rtl:has-[:focus-visible]:[&_.truncate]:[mask-image:linear-gradient(to_left,black_calc(100%-1.75rem),transparent_calc(100%-0.75rem))] pointer-coarse:[&_.truncate]:[mask-image:none]!"
              value={(
                <span className="relative flex shrink-0 items-center gap-1.5">
                  <CopyLinkedReferenceButton url={entry.url} />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="pointer-events-auto inline-flex shrink-0">
                        <button
                          type="button"
                          disabled={!sessionId || !directory}
                          aria-label={t('chat.workStatus.linkedIssues.unlink')}
                          onClick={(event) => {
                            event.stopPropagation();
                            unlinkLinkedThread(entry);
                          }}
                          className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground pointer-coarse:p-2"
                        >
                          <Icon name="close" className="size-[0.8125rem]" />
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={4}>{t('chat.workStatus.linkedIssues.unlink')}</TooltipContent>
                  </Tooltip>
                </span>
              )}
              ariaLabel={entry.kind === 'tracker'
                ? t('chat.workStatus.linkedIssues.openTrackerItem', { identifier: entry.identifier, provider: trackerNameOf(entry.provider) })
                : entry.kind === 'guest' || entry.kind === 'external'
                  ? t('chat.workStatus.linkedIssues.openGuest', { id: entry.identifier })
                  : openLinkedAriaLabel(entry)}
            />
          )),

          ...visibleKnowledge.notes.map((note) => (
            <WorkStatusRow
              key={note.id}
              muted
              leading={renderUnpinButton(() => unpinNote(note.id))}
              label={note.body.trim().split('\n')[0] || note.body.trim()}
              value={<WorkStatusValue tone="muted">{t('chat.workStatus.breakdown.pinnedNote')}</WorkStatusValue>}
            />
          )),
          ...pinnedOnlyPlans.map((plan) => (
            <WorkStatusRow
              key={plan.id}
              muted
              leading={renderUnpinButton(() => unpinPlan(plan.id))}
              label={plan.title}
              value={<WorkStatusValue tone="muted">{t('chat.workStatus.breakdown.pinnedPlan')}</WorkStatusValue>}
            />
          )),
          ...loadedSkills.map((skill) => (
            <WorkStatusRow
              key={`skill:${skill.id}`}
              muted
              icon="book"
              label={<span dir="auto">{skill.name}</span>}
              tooltip={skill.name}
              onClick={() => openLoadedSkill(skill)}
              ariaLabel={t('chat.workStatus.loadedSkills.open', { name: skill.name })}
            />
          )),
        ]}
      />
      {ambientCounts.length > 0 ? (
        <WorkStatusRow muted icon="book" label={ambientCounts.join(' · ')} />
      ) : null}
    </WorkStatusCollapsibleSection>
  );
};

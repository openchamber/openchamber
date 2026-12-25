import { computed, effect } from "nsh";
import type { Accessor } from "nsh";
import { useMemo } from "react";

import { useCopyReferenceLink } from "@/components/references/useCopyReferenceLink";
import { getPrStatusLabel } from "@/components/session/sidebar/prStatusLabel";
import { getIssueStateLook, getTrackerItemStateLook } from "@/components/session/sidebar/sessions/sessionPrSummaries";
import { useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { useOutsideRepository } from "@/components/sourceBoard/useOutsideRepository";
import { useI18n } from "@/lib/i18n";
import { getDistinctLinkedIssues, getLinkedSidebarChanges, getLinkedSidebarIssues } from "@/lib/linkedIssues";
import type { LinkedIssue, RepositoryThreadRef } from "@/lib/linkedIssues";
import type { Session } from "@/lib/opencode/model";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { linkedWorkItem, repositoryThread } from "@/lib/trackedItems/fromLinks";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import { useTrackerDescriptors } from "@/lib/trackers/registry";
import { useFreshestSourceControlVisualSummaryForBranch } from "@/stores/useGitHubPrStatusStore";
import type { PrVisualSummary } from "@/stores/useGitHubPrStatusStore";
import { useEffectiveGitDirectory, useGitStore } from "@/stores/useGitStore";
import { useTrackedIssueStates, useTrackedPullVisualSummaries, useTrackedWorkItemStates } from "@/stores/useTrackedItemsStore";
import * as sessionActions from "@/sync/session-actions";

import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameJson } from "../../state/same-json";
import type { WorkStatusContextSectionProps, WorkStatusLinkedLook } from "../../ui/work-status-context-section";

type LinkScope = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  session: Accessor<Session | undefined>;
  visible: Accessor<boolean>;
};
type LinkInputs = Pick<WorkStatusContextSectionProps,
  "linked" | "urlMatcher" | "linkedLooks" | "linkedRepository" | "trackerNames" | "onUnlink" | "onOpenLinked" | "onCopyLink">;

const sameLooks = (one: LinkInputs["linkedLooks"], other: LinkInputs["linkedLooks"]) => sameJson([...one ?? []], [...other ?? []]);

function useLinkedThreads(session: Session | undefined, directory: string | null) {
  const { t } = useI18n();
  const matcher = useRepositoryUrlMatcher();
  const linked = useMemo(() => getDistinctLinkedIssues(session, matcher), [session, matcher]);
  const threads = useMemo(() => {
    const issues = getLinkedSidebarIssues(session, matcher);
    return {
      changes: getLinkedSidebarChanges(session, matcher).flatMap(({ repository, url, title }) => (
        repository ? [{ ref: repository, item: repositoryThread("pull", repository), url, title }] : []
      )),
      issueRefs: issues.flatMap((issue) => (issue.source === "repository" ? [issue.ref] : [])),
      issueItems: issues.flatMap((issue) => (issue.source === "repository" ? [repositoryThread(issue.ref.thread, issue.ref)] : [])),
      trackerEntries: issues.flatMap((issue) => (issue.source === "tracker" ? [{ key: issue.key, identifier: issue.identifier }] : [])),
      workItems: issues.flatMap((issue) => (issue.source === "tracker" ? [linkedWorkItem(issue)] : [])),
    };
  }, [session, matcher]);
  const { changes, issueRefs, issueItems, trackerEntries, workItems } = threads;
  const items = useMemo(() => [...changes.map(({ item }) => item), ...issueItems, ...workItems], [changes, issueItems, workItems]);
  const changeSummaries = useTrackedPullVisualSummaries(changes);
  const issueStates = useTrackedIssueStates(issueItems);
  const workItemStates = useTrackedWorkItemStates(workItems);
  const gitDirectory = useEffectiveGitDirectory(directory);
  const branch = useGitStore((state) => (gitDirectory ? state.directories.get(gitDirectory)?.status?.current?.trim() || null : null));
  const branchSummary = useFreshestSourceControlVisualSummaryForBranch(gitDirectory, branch);

  const looks = useMemo(() => {
    const byKey = new Map<string, WorkStatusLinkedLook>();
    const addChange = (summary: PrVisualSummary, ref: RepositoryThreadRef) => {
      const descriptor = matcher.descriptorOf(ref.provider);
      byKey.set(ref.key, {
        color: `var(--pr-${summary.visualState})`,
        reference: formatChangeRequestReference(descriptor, ref.number),
        status: getPrStatusLabel(summary, descriptor.terminology.changeRequest, t),
      });
    };
    changes.forEach(({ ref }, index) => {
      const summary = changeSummaries[index];
      if (summary) addChange(summary, ref);
    });
    issueRefs.forEach((ref, index) => {
      const state = issueStates[index];
      if (!state) return;
      const { color, statusKey } = getIssueStateLook(state.state);
      byKey.set(ref.key, { color, reference: `${matcher.descriptorOf(ref.provider).terminology.issuePrefix}${ref.number}`, status: t(statusKey) });
    });
    trackerEntries.forEach(({ key, identifier }, index) => {
      const state = workItemStates[index]?.state;
      if (state) byKey.set(key.toLowerCase(), { color: getTrackerItemStateLook(state.category).color, reference: identifier, status: state.name });
    });
    const repository = branchSummary?.repo;
    if (branchSummary && repository) {
      const current = changes.find(({ ref }) => (
        ref.provider === branchSummary.provider && ref.number === branchSummary.number
        && ref.owner.toLowerCase() === repository.owner.toLowerCase() && ref.repo.toLowerCase() === repository.repo.toLowerCase()
      ));
      if (current) addChange(branchSummary, current.ref);
    }
    return byKey;
  }, [branchSummary, changeSummaries, changes, issueRefs, issueStates, matcher, t, trackerEntries, workItemStates]);
  return { linked, matcher, looks, items };
}

export function createWorkStatusLinks(scope: LinkScope): Accessor<LinkInputs> {
  const threads = useHook(() => useLinkedThreads(scope.session(), scope.directory()));
  const tracked = memo(() => (scope.visible() ? threads().items : []), sameJson);
  effect(() => {
    const items = tracked();
    if (items.length > 0) useHook(() => useTrackedItems(items));
  });
  const linked = memo(() => threads().linked, sameJson);
  const looks = memo(() => threads().looks, sameLooks);
  const opener = useHook(() => useOpenTrackerItem());
  const copy = useHook(() => useCopyReferenceLink());
  const descriptors = useHook(() => useTrackerDescriptors());
  const trackerNames = memo(() => new Map(descriptors().map(({ id, name }) => [id, name])));
  const urls = memo(() => [...new Set(linked().map(({ url }) => url))], sameJson);
  const repositories = computed(() => new Map(urls().map((url) => [url, useHook(() => useOutsideRepository(url, scope.directory()))])));
  const unlink = async (entry: LinkedIssue) => {
    const sessionId = scope.sessionId();
    const directory = scope.directory();
    if (sessionId && directory) await sessionActions.setLinkedIssue(sessionId, directory, entry, false);
  };
  const open: LinkInputs["onOpenLinked"] = (entry, event) => opener()(entry.url, scope.directory(), event);
  const copyLink = (url: string) => copy()(url);
  const linkedRepository = (url: string) => repositories().get(url)?.() ?? null;
  return () => ({
    linked: linked(),
    urlMatcher: threads().matcher,
    linkedLooks: looks(),
    linkedRepository,
    trackerNames: trackerNames(),
    onUnlink: unlink,
    onOpenLinked: open,
    onCopyLink: copyLink,
  });
}

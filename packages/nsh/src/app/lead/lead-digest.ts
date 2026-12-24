import { computed, type Accessor } from "nsh";

import { trackState, type LeadChild } from "@/components/chat/column/leadTracks";
import { useLeadDraft } from "@/hooks/useLeadOverview";
import { answeredQuestionKey, getLeadDigest, readSessionReport } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useBackgroundWorkSessionIds, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { leadReplies, type LeadDigest } from "./lead-replies";

export type LeadTarget = { sessionId: string; directory: string; owner: string };

export function leadDigest(target: LeadTarget, active: Accessor<boolean>) {
  const metadata = select(useGlobalSessionsStore, (state) => state.entityById.get(target.sessionId)?.metadata);
  const digest = memo((): LeadDigest | null => {
    const current = metadata();
    return current ? getLeadDigest({ metadata: current }) : null;
  });
  const draft = useHook(() => useLeadDraft(target.owner, metadata() ? digest() : undefined));
  const busy = select(useGlobalSessionStatusStore, (state) => state.activeSessionIds.has(target.sessionId));
  const sent = memo(() => draft().current.sentAnswers.size + draft().current.sentSuggestions.size);
  const { replies, repliesKnown } = leadReplies({ ...target, digest, active, revision: () => `${busy()}:${sent()}` });
  const openQuestions = computed(() => digest()?.questions.filter((item) => {
    const key = answeredQuestionKey(item);
    const { answered } = replies();
    return !draft().current.sentAnswers.has(key) && !answered.has(key) && !answered.has(item.id) && !answered.has(item.title);
  }) ?? []);
  return { digest, replies, repliesKnown, draft, sent, openQuestions };
}

export type LeadDigestState = ReturnType<typeof leadDigest>;

export function leadChildren(ids: Accessor<readonly string[]>): Accessor<ReadonlyMap<string, LeadChild>> {
  const background = useHook(() => useBackgroundWorkSessionIds(ids()));
  return computed(() => {
    const { entityById } = track(useGlobalSessionsStore);
    const running = track(useGlobalSessionStatusStore).activeSessionIds;
    const asking = track(useGlobalBlockingRequestsStore).bySession;
    return new Map(ids().flatMap((id) => {
      const session = entityById.get(id);
      if (!session) return [];
      const pending = asking.get(id);
      const permission = (pending?.permissions.length ?? 0) > 0;
      const form = (pending?.forms.length ?? 0) + (pending?.pages.length ?? 0) > 0;
      return [[id, {
        session,
        state: trackState(readSessionReport(session), running.has(id) || background().has(id), permission || form ? { permission, form } : null),
      }] as const];
    }));
  });
}

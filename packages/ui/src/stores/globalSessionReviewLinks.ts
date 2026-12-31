import type { Session } from '@/lib/opencode/model';
import { getReviewTransferDirection, type ReviewTransferDirection } from '@/lib/reviewFlow';
import { getOriginalSessionID, getReviewSessionID } from '@/lib/sessionReviewMetadata';
import type { GlobalSessionStructureMutation } from './globalSessionStructure';

export const touchesReviewLinks = (mutations: readonly GlobalSessionStructureMutation[]): boolean => (
  mutations.some(({ previous, next }) => (
    Boolean(previous && getReviewTransferDirection(previous)) || Boolean(next && getReviewTransferDirection(next))
  ))
);

export const buildReviewTransferMap = (sessions: Session[]): Map<string, ReviewTransferDirection> => {
  const next = new Map<string, ReviewTransferDirection>()
  const activeIds = new Set(sessions.map((s) => s.id))
  for (const session of sessions) {
    const direction = getReviewTransferDirection(session)
    if (!direction) continue
    const targetSessionId = direction === 'review-to-original'
      ? getOriginalSessionID(session)
      : getReviewSessionID(session)
    if (!targetSessionId || !activeIds.has(targetSessionId)) continue
    next.set(session.id, direction)
  }
  return next
}

import { z } from 'zod';
import { parseMetadata } from '@/lib/metadataParse';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';
import type { Metadata, Session } from '@/lib/opencode/model';

const workSchema = z.object({
  state: z.enum(['open', 'done']),
  openedAt: z.number().optional(),
  openedBy: z.enum(['auto', 'jev', 'user']).optional(),
  doneAt: z.number().optional(),
  suggestDoneAt: z.number().optional(),
});

export type SessionWork = z.infer<typeof workSchema>;

const namespaceSchema = z.object({ openchamber: z.object({ work: workSchema }) });

export function getSessionWork(session: Session | null | undefined): SessionWork | null {
  return parseMetadata(namespaceSchema, session?.metadata).data?.openchamber.work ?? null;
}

const inWorkSchema = z.object({ openchamber: z.object({ work: z.object({ state: z.literal('open') }) }) });

export function isSessionInWork(session: Session | null | undefined): boolean {
  return parseMetadata(inWorkSchema, session?.metadata).success;
}

export function isDoneSuggested(session: Session | null | undefined): boolean {
  const work = getSessionWork(session);
  return work?.state === 'open' && isHintCurrent(session, work.suggestDoneAt);
}

const reviewOfferSchema = z.object({ openchamber: z.object({ reviewOffer: z.object({ at: z.number() }) }) });

export function isReviewSuggested(session: Session | null | undefined, doneHintEnabled = true): boolean {
  const offeredAt = parseMetadata(reviewOfferSchema, session?.metadata).data?.openchamber.reviewOffer.at;
  return isHintCurrent(session, offeredAt) && !(doneHintEnabled && isDoneSuggested(session));
}

const waitingSchema = z.object({ openchamber: z.object({ turnSigns: z.object({ at: z.number(), waits_reader: z.literal(true) }) }) });

export function isWaitingOnYou(session: Session | null | undefined): boolean {
  const at = parseMetadata(waitingSchema, session?.metadata).data?.openchamber.turnSigns.at;
  if (!session || at === undefined || session.revert || getSessionGoal(session)?.status === 'active') return false;
  const work = getSessionWork(session);
  if (work?.state === 'done' && (work.doneAt ?? 0) >= at) return false;
  return at >= Math.max(session.time?.idle ?? 0, session.time?.busy ?? 0);
}

function isHintCurrent(session: Session | null | undefined, writtenAt: number | undefined): boolean {
  if (!session || writtenAt === undefined) return false;
  return writtenAt >= (session.time?.idle ?? 0);
}

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

export function withSessionWorkClosed(metadata: Metadata, now: number): Metadata {
  return inWorkSchema.safeParse(metadata).success ? withSessionWorkState(metadata, 'done', now) : metadata;
}

export function withSessionWorkState(metadata: Metadata, state: SessionWork['state'], now: number): Metadata {
  const namespace = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  const current = namespaceSchema.safeParse(metadata).data?.openchamber.work ?? null;
  if (current?.state === state) return metadata;
  if (state === 'open') {
    return { ...metadata, openchamber: { ...namespace, work: { state: 'open', openedAt: now, openedBy: 'user' } } };
  }
  const work: Metadata = { state: 'done', doneAt: now };
  if (current?.openedAt !== undefined) work.openedAt = current.openedAt;
  if (current?.openedBy !== undefined) work.openedBy = current.openedBy;
  const { turnSigns: _dismissed, ...rest } = namespace;
  return { ...metadata, openchamber: { ...rest, work } };
}

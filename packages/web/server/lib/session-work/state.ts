import { z } from 'zod';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';

const workSchema = z.object({
  state: z.enum(['open', 'done']),
  openedAt: z.number().optional(),
  openedBy: z.enum(['auto', 'jev', 'user']).optional(),
  doneAt: z.number().optional(),
  suggestDoneAt: z.number().optional(),
});

export type Work = z.infer<typeof workSchema>;

export interface WorkPatch {
  state?: Work['state'];
  openedAt?: number;
  openedBy?: NonNullable<Work['openedBy']>;
  doneAt?: number | null;
  suggestDoneAt?: number | null;
}

export type WorkMetadataPatch = {
  openchamber: {
    work?: WorkPatch;
    reviewOffer?: { at: number } | null;
    turnSigns?: { forMessageID: string; at: number; waits_reader: true } | null;
  };
};

interface PatchTime {
  now: number;
}

interface OpenRule {
  pinnedInWork: boolean;
}

const metadataSchema = z.object({ openchamber: z.object({ work: workSchema }) });
const pinnedSchema = z.object({ openchamber: z.object({ pinned: z.object({ at: z.number() }) }) });

export const isPinnedMetadata = (metadata: SessionMetadata | null | undefined) => pinnedSchema.safeParse(metadata).success;
const reviewOfferSchema = z.object({ openchamber: z.object({ reviewOffer: z.object({ at: z.number() }) }) });

const waitingSignSchema = z.object({ openchamber: z.object({ turnSigns: z.object({ forMessageID: z.string(), at: z.number(), waits_reader: z.literal(true) }) }) });

export const readWaitingSign = (metadata: SessionMetadata | null | undefined) => waitingSignSchema.safeParse(metadata).data?.openchamber.turnSigns ?? null;

export const renewWaitingSignPatch = (metadata: SessionMetadata | null | undefined, sign: { forMessageID: string; at: number }, { now }: PatchTime): WorkMetadataPatch | null => {
  const current = readWaitingSign(metadata);
  if (current?.forMessageID !== sign.forMessageID || current.at !== sign.at) return null;
  const work = readWork(metadata);
  if (work?.state === 'done' && (work.doneAt ?? 0) >= sign.at) return null;
  return { openchamber: { turnSigns: { ...current, at: now } } };
};

export const dropWaitingSignPatch = (metadata: SessionMetadata | null | undefined, { forMessageID }: { forMessageID: string }): WorkMetadataPatch | null =>
  (readWaitingSign(metadata)?.forMessageID === forMessageID ? { openchamber: { turnSigns: null } } : null);

export const readWork = (metadata: SessionMetadata | null | undefined) => metadataSchema.safeParse(metadata).data?.openchamber.work ?? null;

const closesWorkSchema = z.looseObject({ openchamber: z.looseObject({ work: z.looseObject({ state: z.literal('done') }) }) });

export const settleWorkClose = (patch: SessionMetadata, { now }: PatchTime): SessionMetadata => {
  const closing = closesWorkSchema.safeParse(patch).data;
  if (!closing) return patch;
  const { openchamber } = closing;
  return { ...closing, openchamber: { ...openchamber, work: { ...openchamber.work, doneAt: now }, turnSigns: null } };
};

const patchOf = (work: WorkPatch): WorkMetadataPatch => ({ openchamber: { work } });

export const openPatch = (metadata: SessionMetadata | null | undefined, { requestAt, now, pinnedInWork }: PatchTime & OpenRule & { requestAt: number }) => {
  if (!pinnedInWork && isPinnedMetadata(metadata)) return null;
  const work = readWork(metadata);
  if (work?.state === 'open') return null;
  if (work?.state === 'done' && Number.isFinite(requestAt) && (work.doneAt ?? 0) >= requestAt) return null;
  return patchOf({ state: 'open', openedAt: now, openedBy: 'auto', doneAt: null, suggestDoneAt: null });
};

export const userStatePatch = (metadata: SessionMetadata | null | undefined, { state, now, pinnedInWork }: PatchTime & OpenRule & { state: Work['state'] }) => {
  if (readWork(metadata)?.state === state) return null;
  if (state === 'open' && !pinnedInWork && isPinnedMetadata(metadata)) return null;
  if (state === 'open') return patchOf({ state: 'open', openedAt: now, openedBy: 'user', doneAt: null, suggestDoneAt: null });
  const patch = patchOf({ state: 'done', doneAt: now, suggestDoneAt: null });
  if (readWaitingSign(metadata)) patch.openchamber.turnSigns = null;
  return patch;
};

export const suggestDonePatch = (metadata: SessionMetadata | null | undefined, { now }: PatchTime) => {
  if (readWork(metadata)?.state !== 'open') return null;
  const patch = patchOf({ suggestDoneAt: now });
  if (reviewOfferSchema.safeParse(metadata).success) patch.openchamber.reviewOffer = null;
  return patch;
};

export const offerReviewPatch = (_metadata: SessionMetadata | null | undefined, { now }: PatchTime): WorkMetadataPatch => ({ openchamber: { reviewOffer: { at: now } } });

export const waitingOnYouPatch = (metadata: SessionMetadata | null | undefined, { forMessageID, answeredAt, workBefore, now }: PatchTime & { forMessageID: string; answeredAt: number; workBefore: Work | null }): WorkMetadataPatch | null => {
  const work = readWork(metadata);
  if (work?.state === 'done' && (work.doneAt !== workBefore?.doneAt || (work.doneAt ?? 0) >= answeredAt)) return null;
  if (work?.state === 'open' && workBefore?.state === 'open' && work.openedAt !== workBefore.openedAt) return null;
  return { openchamber: { turnSigns: { forMessageID, at: now, waits_reader: true } } };
};

export const clearSuggestionPatch = (metadata: SessionMetadata | null | undefined): WorkMetadataPatch | null => {
  const patch: WorkMetadataPatch['openchamber'] = {};
  if (readWork(metadata)?.suggestDoneAt !== undefined) patch.work = { suggestDoneAt: null };
  if (reviewOfferSchema.safeParse(metadata).success) patch.reviewOffer = null;
  return Object.keys(patch).length > 0 ? { openchamber: patch } : null;
};

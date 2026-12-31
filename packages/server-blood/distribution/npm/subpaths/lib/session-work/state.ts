import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-work/state.js';

const time = z.object({ at: z.number() });
const pin = z.object({ openchamber: z.object({ pinned: time }) });
const review = z.object({ openchamber: z.object({ reviewOffer: time }) });
const sign = z.object({ openchamber: z.object({ turnSigns: z.object({ forMessageID: z.string(), at: z.number(), waits_reader: z.literal(true) }) }) });
const timestamp = z.number().optional();
const work = z.object({ openchamber: z.object({ work: z.object({
  state: z.enum(['open', 'done']), openedAt: timestamp, openedBy: z.enum(['auto', 'jev', 'user']).optional(),
  doneAt: timestamp, suggestDoneAt: timestamp,
}) }) });
const closing = z.looseObject({ openchamber: z.looseObject({ work: z.looseObject({ state: z.literal('done') }) }) });
export const isPinnedMetadata: typeof API.isPinnedMetadata = data => pin.safeParse(data).success;
export const readWaitingSign: typeof API.readWaitingSign = data => sign.safeParse(data).data?.openchamber.turnSigns ?? null;
export const readWork: typeof API.readWork = data => work.safeParse(data).data?.openchamber.work ?? null;
type Metadata = Parameters<typeof readWork>[0];
type Options = { now?: number; forMessageID?: string; at?: number; pinnedInWork?: boolean; state?: API.Work['state'];
  requestAt?: number; answeredAt?: number; workBefore?: API.Work | null };
type Fields = [Options, API.Work | null, ReturnType<typeof readWaitingSign>, boolean, boolean];
const patch = binding<{
  (mode: 'close', time: { now: number }, work: null, sign: null, review: false, pinned: false, parsed: z.infer<typeof closing> | undefined,
    data: Metadata): ReturnType<typeof API.settleWorkClose>;
  (mode: 'offer', options: { now: number }): API.WorkMetadataPatch;
  (mode: 'auto' | 'user' | 'suggest' | 'clear' | 'wait' | 'drop' | 'renew', ...args: Fields): API.WorkMetadataPatch | null;
}>('core.workPatch');
const fields = (data: Metadata, options: Options): Fields => [
  options, readWork(data), readWaitingSign(data), review.safeParse(data).success, isPinnedMetadata(data),
];
export const settleWorkClose: typeof API.settleWorkClose = (data, options) =>
  patch('close', options, null, null, false, false, closing.safeParse(data).data, data);
export const renewWaitingSignPatch: typeof API.renewWaitingSignPatch = (data, current, options) =>
  patch('renew', ...fields(data, { ...current, now: options.now }));
export const dropWaitingSignPatch: typeof API.dropWaitingSignPatch = (data, options) => patch('drop', ...fields(data, options));
export const openPatch: typeof API.openPatch = (data, options) => patch('auto', ...fields(data, options));
export const userStatePatch: typeof API.userStatePatch = (data, options) => patch('user', ...fields(data, options));
export const suggestDonePatch: typeof API.suggestDonePatch = (data, options) => patch('suggest', ...fields(data, options));
export const offerReviewPatch: typeof API.offerReviewPatch = (_data, options) => patch('offer', options);
export const waitingOnYouPatch: typeof API.waitingOnYouPatch = (data, options) => patch('wait', ...fields(data, options));
export const clearSuggestionPatch: typeof API.clearSuggestionPatch = data => patch('clear', ...fields(data, {}));

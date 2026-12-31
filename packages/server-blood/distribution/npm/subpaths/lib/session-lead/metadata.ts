import { createHash } from 'node:crypto';
import { z } from 'zod';
import { isLeadSession } from './lead-policy.js';
import { binding } from '../../native.js';
import { leadMarkSchema } from '../../lead-mark.js';
import { storedId } from '../pools/names.js';
import { isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/session-lead/metadata.js';
export type * from '../../../contracts/lib/session-lead/metadata.js';
export { leadMarkSchema };

export const DIGEST_LIMITS: typeof API.DIGEST_LIMITS = Object.freeze({
  questions: 12, tracks: 12, suggestions: 3, title: 120, aboutMin: 40, about: 800, question: 300,
  optionsMin: 2, options: 5, label: 60, effect: 200, trackTitle: 60, trackLine: 200, suggestion: 300,
});
export const LEAD_BOT_KEYS = Object.freeze([
  'antenna', 'wizard', 'crown', 'halo', 'flag', 'bowler', 'horns', 'cat',
  'headphones', 'sprout', 'visor', 'cyclops', 'heart', 'bolt', 'antlers', 'tophat',
  'bear', 'bunny', 'chef', 'graduate', 'cowboy', 'signal', 'shades', 'glasses',
] as const);
export const LEAD_COLOR_KEYS = Object.freeze(['keyword', 'string', 'number', 'function', 'type'] as const);
export const LEAD_NO_COLOR = 'none';
export const LEAD_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const DIGEST_SECTIONS = ['questions', 'tracks', 'suggestions'] as const;
export const sectionInputSchema = z.union([z.array(z.unknown()), z.string(), z.null()]).optional();

const text = z.string();
const optional = z.catch(text.optional(), undefined);
const strings = z.array(text).catch([]);
const timestamp = z.number().finite();
const ids = z.array(text.trim().min(1).max(200));
const long = text.trim().min(1).max(1000);
const links = {
  assignmentIds: ids.max(200).optional(), reportIds: ids.max(200).optional(), goal: long.optional(),
  sessionIds: ids.max(200).optional(), results: z.array(long).max(20).optional(),
};
const squads = ids.max(64).optional();
export const trackSchema: typeof API.trackSchema = z.object({
  id: text, title: text, line: text, sessionId: optional, ...links, poolIds: squads,
});
const question = z.object({
  directionId: optional, id: text, title: text, about: text, question: text,
  options: z.array(z.object({ label: text, effect: optional })).catch([]), recommended: optional,
  sessionId: optional, at: timestamp,
});
const source = z.object({
  questions: z.array(question).optional().catch(undefined), tracks: z.array(trackSchema).optional().catch(undefined),
  needsYou: z.array(z.union([
    text.transform(question => ({ question, options: [], recommended: undefined })),
    z.object({ question: text, options: strings, recommended: optional }),
  ])).catch([]),
  now: strings, suggestions: strings, updatedAt: timestamp,
  news: z.array(z.union([text.transform(text => ({ text, at: undefined })), z.object({ text, at: timestamp })])).catch([]),
});
const convert = binding<(value: z.infer<typeof source>) => API.LeadDigest>('core.leadRead');
const lead = leadMarkSchema.extend({
  summary: z.object({ sessionId: text, text, at: timestamp }).optional().catch(undefined),
  digest: source.transform(value => convert(value)).optional().catch(undefined),
  dismissed: strings.optional(), answered: strings.optional(),
  avatar: z.object({ icon: text, color: optional }).optional().catch(undefined),
});
const metadata = z.object({ openchamber: z.object({ lead }) });
export const readLead: typeof API.readLead = (value, parentID = null) => {
  const parsed = metadata.safeParse(value).data;
  return parsed && isLeadSession({ metadata: parsed, parentID }) ? parsed.openchamber.lead : null;
};
export const answeredKey: typeof API.answeredKey = ({ id, at }) => `${id}@${at}`;
export const answeredAfter = binding<typeof API.answeredAfter>('core.leadAnswers');
export const openDigest = binding<typeof API.openDigest>('core.leadOpen');

const validId = /^[a-z0-9][a-z0-9-]{0,39}$/;
const field = text.nullish();
const close = z.object({ id: text, close: z.literal(true) });
const options = z.array(z.union([text.transform(label => ({ label })), z.object({ label: text, effect: field })]));
const questions = z.array(z.union([close, z.object({
  id: text.optional(), close: z.literal(false).optional(), directionId: text.regex(validId).optional(), title: field, about: field, question: field,
  options: options.nullish(), recommended: field, sessionId: field,
}).transform(input => ({
  ...input, generated: input.id === undefined,
  id: input.id ?? `q-${createHash('sha256').update(JSON.stringify([
    input.title, input.about, input.question, input.options, input.recommended, input.sessionId, input.directionId,
  ])).digest('hex').slice(0, 20)}`,
}))]));
const tracks = z.array(z.union([
  close.extend({ ...links, squadIds: squads, line: text.trim().min(1).max(300).optional() }),
  z.object({ id: text, title: field, line: field, sessionId: field, ...links, squadIds: squads }),
]).transform(({ squadIds, ...data }) => ({ ...data, poolIds: squadIds?.map(storedId) })));
function list(input: z.infer<typeof sectionInputSchema>): unknown[] | null {
  if (!isString(input)) return input ?? [];
  if (!input.trim().startsWith('[')) return input.split(/\r?\n/);
  try { return z.array(z.unknown()).parse(JSON.parse(input)); } catch { return null; }
}
const clean = (line?: string | null) => (line ?? '').replace(/^\s*[-*]\s+/, '').replace(/\s+/g, ' ').trim();
const normalize = (line: string) => line.toLowerCase().replace(/\s+/g, ' ').trim();
type Sections = {
  questions: z.infer<typeof questions> | undefined;
  tracks: z.infer<typeof tracks> | undefined;
  suggestions: string[] | null | undefined;
};
const parse = binding<(input: Sections, stored: readonly API.LeadTrack[], trim: typeof clean, id: RegExp) =>
  ReturnType<typeof API.parseDigestInput>>('core.leadParse');
export const parseDigestInput: typeof API.parseDigestInput = (input, stored = []) => parse({
  questions: questions.safeParse(list(input.questions)).data,
  tracks: tracks.safeParse(list(input.tracks)).data,
  suggestions: input.suggestions == null ? null : z.array(text).safeParse(list(input.suggestions)).data,
}, stored, clean, validId);
const apply = binding<(...args: [...Parameters<typeof API.applyDigestChanges>, typeof normalize]) =>
  ReturnType<typeof API.applyDigestChanges>>('core.leadApply');
export const applyDigestChanges: typeof API.applyDigestChanges = (value, changes, at) => apply(value, changes, at, normalize);
export const digestForLead: typeof API.digestForLead = ({ questions, suggestions, updatedAt }) => ({ questions, suggestions, updatedAt });
export const digestPatch: typeof API.digestPatch = ({ digest, answered }) => {
  const patch: ReturnType<typeof API.digestPatch>['openchamber']['lead'] = { digest: { ...digest, needsYou: null, now: null } };
  if (answered) patch.answered = answered;
  return { openchamber: { lead: patch } };
};

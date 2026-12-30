import { createHash } from 'node:crypto';
import { z } from 'zod';
import { storedId } from '../pools/names.js';
import { isLeadSession } from './lead-policy.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionMetadata as KnowledgeSessionMetadata } from '../session-knowledge/contracts.js';

export const DIGEST_LIMITS = Object.freeze({
  questions: 12,
  tracks: 12,
  suggestions: 3,
  title: 120,
  aboutMin: 40,
  about: 800,
  question: 300,
  optionsMin: 2,
  options: 5,
  label: 60,
  effect: 200,
  trackTitle: 60,
  trackLine: 200,
  suggestion: 300,
});

const REFUSED_OVER = 1.5;
const TRACKS_REFUSED = 20;
const EFFECT_REFUSED_OVER = 2;

const DIGEST_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const optionSchema = z.object({ label: z.string(), effect: z.string().optional().catch(undefined) });

const questionSchema = z.object({
  directionId: z.string().optional().catch(undefined),
  id: z.string(),
  title: z.string(),
  about: z.string(),
  question: z.string(),
  options: z.array(optionSchema).catch([]),
  recommended: z.string().optional().catch(undefined),
  sessionId: z.string().optional().catch(undefined),
  at: z.number().finite(),
});

const links = {
  assignmentIds: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  reportIds: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  goal: z.string().trim().min(1).max(1000).optional(),
  sessionIds: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  poolIds: z.array(z.string().trim().min(1).max(200)).max(64).optional(),
  results: z.array(z.string().trim().min(1).max(1000)).max(20).optional(),
};
const { poolIds: squadIds, ...plainLinks } = links;
const givenLinks = { ...plainLinks, squadIds };
export const trackSchema = z.object({ id: z.string(), title: z.string(), line: z.string(), sessionId: z.string().optional().catch(undefined), ...links });

const newsSchema = z.object({ text: z.string(), at: z.number().finite() });

export type LeadQuestion = z.infer<typeof questionSchema>;
export type LeadTrack = z.infer<typeof trackSchema>;
type LeadNews = z.infer<typeof newsSchema>;

export type LeadDigest = {
  questions: LeadQuestion[];
  tracks: LeadTrack[];
  news?: LeadNews[];
  suggestions: string[];
  updatedAt: number;
};

const lineQuestionSchema = z.union([
  z.string().transform((question) => ({ question, options: new Array<string>(), recommended: undefined })),
  z.object({ question: z.string(), options: z.array(z.string()).catch([]), recommended: z.string().optional().catch(undefined) }),
]);

const shortHash = (text: string) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(36);
};

const digestSchema = z.object({
  questions: z.array(questionSchema).optional().catch(undefined),
  tracks: z.array(trackSchema).optional().catch(undefined),
  needsYou: z.array(lineQuestionSchema).catch([]),
  now: z.array(z.string()).catch([]),
  news: z.array(z.union([z.string().transform((text) => ({ text, at: undefined })), newsSchema])).catch([]),
  suggestions: z.array(z.string()).catch([]),
  updatedAt: z.number().finite(),
}).transform(({ questions, tracks, needsYou, now, news, suggestions, updatedAt }): LeadDigest => {
  const cards = questions ?? needsYou.map(({ question, options, recommended }): LeadQuestion => {
    const card: LeadQuestion = {
      id: `q-${shortHash(question)}`,
      title: question,
      about: '',
      question: '',
      options: options.map((label) => ({ label })),
      at: updatedAt,
    };
    if (recommended) card.recommended = recommended;
    return card;
  });
  const digest: LeadDigest = {
    questions: cards,
    tracks: tracks ?? now.map((line, index) => ({ id: `s-${index + 1}`, title: '', line })),
    suggestions,
    updatedAt,
  };
  if (news.length) digest.news = news.map(({ text, at }) => ({ text, at: at ?? updatedAt }));
  return digest;
});

export const LEAD_BOT_KEYS = Object.freeze([
  'antenna', 'wizard', 'crown', 'halo', 'flag', 'bowler', 'horns', 'cat',
  'headphones', 'sprout', 'visor', 'cyclops', 'heart', 'bolt', 'antlers', 'tophat',
  'bear', 'bunny', 'chef', 'graduate', 'cowboy', 'signal', 'shades', 'glasses',
] as const);

export const LEAD_COLOR_KEYS = Object.freeze(['keyword', 'string', 'number', 'function', 'type'] as const);

export const LEAD_NO_COLOR = 'none';

export const LEAD_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const leadMarkSchema = z.object({
  at: z.number().finite(),
});

const leadSchema = leadMarkSchema.extend({
  summary: z.object({ sessionId: z.string(), text: z.string(), at: z.number().finite() }).optional().catch(undefined),
  digest: digestSchema.optional().catch(undefined),
  dismissed: z.array(z.string()).catch([]).optional(),
  answered: z.array(z.string()).catch([]).optional(),
  avatar: z.object({ icon: z.string(), color: z.string().optional().catch(undefined) }).optional().catch(undefined),
});

const metadataSchema = z.object({ openchamber: z.object({ lead: leadSchema }) });

export type Lead = z.infer<typeof leadSchema>;

export const readLead = (metadata: SessionMetadata | KnowledgeSessionMetadata | null | undefined, parentID?: string | null): Lead | null => {
  const parsed = metadataSchema.safeParse(metadata).data;
  return parsed && isLeadSession({ metadata: parsed, parentID }) ? parsed.openchamber.lead : null;
};

export const answeredKey = ({ id, at }: Pick<LeadQuestion, 'id' | 'at'>) => `${id}@${at}`;

const answeredTest = (lead: Pick<Lead, 'answered'>) => {
  const answered = new Set(lead.answered ?? []);
  return (question: LeadQuestion) => answered.has(answeredKey(question));
};

const ANSWERED_LIMIT = 50;

export const answeredAfter = (lead: Pick<Lead, 'digest' | 'answered'>, add: readonly string[], remove: readonly string[]): string[] => {
  const current = new Set((lead.digest?.questions ?? []).map(answeredKey));
  const removed = new Set(remove);
  const added = new Set(add.filter((key) => current.has(key) && !removed.has(key)));
  const kept = (lead.answered ?? []).filter((key) => !removed.has(key) && !added.has(key));
  return [...kept, ...added].slice(-ANSWERED_LIMIT);
};

export const openDigest = (lead: Pick<Lead, 'digest' | 'answered'>): LeadDigest | undefined => {
  if (!lead.digest) return undefined;
  const isAnswered = answeredTest(lead);
  return { ...lead.digest, questions: lead.digest.questions.filter((question) => !isAnswered(question)) };
};

const jsonListSchema = z.string().transform((text, context) => {
  try {
    return z.array(z.unknown()).parse(JSON.parse(text));
  } catch {
    context.addIssue({ code: 'custom', message: 'not a JSON list' });
    return z.NEVER;
  }
});

export const sectionInputSchema = z.union([z.array(z.unknown()), z.string(), z.null()]).optional();
type SectionInput = z.infer<typeof sectionInputSchema>;

export const DIGEST_SECTIONS = ['questions', 'tracks', 'suggestions'] as const;
export type DigestInput = Partial<Record<typeof DIGEST_SECTIONS[number], SectionInput>>;

const listOf = (value: SectionInput): unknown[] | null => {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  if (!value.trim().startsWith('[')) return value.split(/\r?\n/);
  return jsonListSchema.safeParse(value.trim()).data ?? null;
};

const cleanLine = (item: string | null | undefined) => (item ?? '').replace(/^\s*[-*]\s+/, '').replace(/\s+/g, ' ').trim();

const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

type Parsed<Value> = { value: Value } | { error: string };

const overLimit = (what: string, text: string, limit: number, refusedOver = REFUSED_OVER) => (text.length > limit * refusedOver
  ? `${what} is ${text.length} characters; the limit is ${limit}: "${text.slice(0, 60)}…"`
  : null);

const readSuggestions = (value: SectionInput): Parsed<string[]> => {
  const list = z.array(z.string()).safeParse(listOf(value));
  if (!list.success) return { error: 'suggestions must be a list of strings' };
  const items = list.data.map(cleanLine).filter(Boolean);
  const long = items.map((item) => overLimit('A line of suggestions', item, DIGEST_LIMITS.suggestion)).find(Boolean);
  return long ? { error: long } : { value: items };
};

const optionalText = z.string().nullish();
const closeInputSchema = z.object({ id: z.string(), close: z.literal(true) });
const optionInputSchema = z.union([
  z.string().transform((label) => ({ label, effect: undefined })),
  z.object({ label: z.string(), effect: optionalText }),
]);
const questionInputSchema = z.union([closeInputSchema, z.object({
  directionId: z.string().regex(DIGEST_ID).optional(),
  id: z.string().optional(),
  close: z.literal(false).optional(),
  title: optionalText,
  about: optionalText,
  question: optionalText,
  options: z.array(optionInputSchema).nullish(),
  recommended: optionalText,
  sessionId: optionalText,
}).transform(input => ({
  ...input, generated: input.id === undefined,
  id: input.id ?? `q-${createHash('sha256').update(JSON.stringify([
    input.title, input.about, input.question, input.options, input.recommended, input.sessionId, input.directionId,
  ])).digest('hex').slice(0, 20)}`,
}))]);
const withStoredLinks = <Track extends { squadIds?: string[] | undefined }>({ squadIds, ...track }: Track) => ({ ...track, poolIds: squadIds?.map(storedId) });
const finish = closeInputSchema.extend({ ...givenLinks, line: z.string().trim().min(1).max(DIGEST_LIMITS.trackLine * REFUSED_OVER).optional() }).transform(withStoredLinks);
const trackInputSchema = z.union([finish, z.object({ id: z.string(), title: optionalText, line: optionalText, sessionId: optionalText, ...givenLinks }).transform(withStoredLinks)]);

type Close = z.infer<typeof closeInputSchema>;
export type QuestionChange = Close | (Omit<LeadQuestion, 'at'> & { generated?: true });
export type TrackChange = z.infer<typeof finish> | LeadTrack;

const invalidId = (id: string) => (DIGEST_ID.test(id) ? null : `"${id.slice(0, 60)}" is not an id: use lowercase letters, digits and hyphens, at most 40`);

const readQuestion = (input: z.infer<typeof questionInputSchema>): Parsed<QuestionChange> => {
  if (input.close === true) return { value: input };
  const name = `Question ${input.id}`;
  const title = cleanLine(input.title);
  const about = cleanLine(input.about);
  const question = cleanLine(input.question);
  const aboutRule = 'say which part of the product this is about and what is being done, for a reader who was not in this session';
  if (!title) return { error: `${name} has no title: say in plain words what is being decided` };
  if (!about) return { error: `${name} has no about: ${aboutRule}` };
  if (about.length < DIGEST_LIMITS.aboutMin) return { error: `${name}: its about is ${about.length} characters, and it takes at least ${DIGEST_LIMITS.aboutMin}: ${aboutRule}` };
  if (!question) return { error: `${name} has no question: the one sentence the user answers` };
  const options = new Map<string, { label: string; effect?: string }>();
  for (const option of input.options ?? []) {
    const label = cleanLine(option.label);
    const effect = cleanLine(option.effect);
    if (label && !options.has(label)) options.set(label, effect ? { label, effect } : { label });
  }
  if (input.options?.length && options.size < DIGEST_LIMITS.optionsMin) return { error: `${name} needs at least ${DIGEST_LIMITS.optionsMin} options the user can pick, each { label, effect }` };
  if (options.size > DIGEST_LIMITS.options) return { error: `${name} takes at most ${DIGEST_LIMITS.options} options` };
  const long = [
    overLimit(`The title of ${name.toLowerCase()}`, title, DIGEST_LIMITS.title),
    overLimit(`The about of ${name.toLowerCase()}`, about, DIGEST_LIMITS.about),
    overLimit(`The question of ${name.toLowerCase()}`, question, DIGEST_LIMITS.question),
    ...[...options.values()].flatMap(({ label, effect }) => [
      overLimit(`An option label of ${name.toLowerCase()}`, label, DIGEST_LIMITS.label),
      overLimit(`An option effect of ${name.toLowerCase()}`, effect ?? '', DIGEST_LIMITS.effect, EFFECT_REFUSED_OVER),
    ]),
  ].find(Boolean);
  if (long) return { error: long };
  const recommended = cleanLine(input.recommended);
  if (recommended && !options.has(recommended)) return { error: `${name}: recommended must be one of its option labels, word for word: "${recommended.slice(0, 40)}"` };
  const sessionId = cleanLine(input.sessionId);
  const value: Omit<LeadQuestion, 'at'> & { generated?: true } = { id: input.id, title, about, question, options: [...options.values()] };
  if (input.generated) value.generated = true;
  if (recommended) value.recommended = recommended;
  if (input.directionId) value.directionId = input.directionId;
  if (sessionId) value.sessionId = sessionId;
  return { value };
};

const readTrack = (input: z.infer<typeof trackInputSchema>, stored?: LeadTrack): Parsed<TrackChange> => {
  if ('close' in input) return { value: input };
  const partial = !input.title || !input.line;
  const title = cleanLine(input.title ?? stored?.title);
  const line = cleanLine(input.line ?? stored?.line);
  if (!title) return { error: `Track ${input.id} has no title: name the work in plain words` };
  if (!line) return { error: `Track ${input.id} has no line: one plain line saying where it stands` };
  const long = overLimit(`The title of track ${input.id}`, title, DIGEST_LIMITS.trackTitle) ?? overLimit(`The line of track ${input.id}`, line, DIGEST_LIMITS.trackLine);
  if (long) return { error: long };
  const sessionId = cleanLine(input.sessionId);
  const value: LeadTrack = { ...(partial ? stored : undefined), id: input.id, title, line };
  if (input.goal) value.goal = input.goal;
  if (input.assignmentIds) value.assignmentIds = input.assignmentIds;
  if (input.reportIds) value.reportIds = input.reportIds;
  if (input.sessionIds) value.sessionIds = input.sessionIds;
  if (input.poolIds) value.poolIds = input.poolIds;
  if (input.results) value.results = input.results;
  if (sessionId) value.sessionId = sessionId;
  return { value };
};

const readChanges = <Input extends { id: string }, Change extends { id: string }>(
  value: SectionInput,
  schema: z.ZodType<Input>,
  read: (input: Input) => Parsed<Change>,
  invalidListMessage: string,
): Parsed<Change[]> => {
  const list = z.array(schema).safeParse(listOf(value));
  if (!list.success) return { error: invalidListMessage };
  const changes: Change[] = [];
  for (const input of list.data) {
    const id = invalidId(input.id);
    if (id) return { error: id };
    if (changes.some((change) => change.id === input.id)) return { error: `The id ${input.id} is named twice in one call` };
    const change = read(input);
    if ('error' in change) return change;
    changes.push(change.value);
  }
  return { value: changes };
};

export interface DigestChanges {
  questions: QuestionChange[];
  tracks: TrackChange[];
  suggestions: string[] | null;
}

export const parseDigestInput = (input: DigestInput, storedTracks: readonly LeadTrack[] = []): { changes: DigestChanges } | { error: string } => {
  const questions = readChanges(input.questions, questionInputSchema, readQuestion, 'questions is a list of { id, title, about, question, options: [{ label, effect }], recommended, sessionId } or { id, close: true }');
  if ('error' in questions) return questions;
  const tracks = readChanges(input.tracks, trackInputSchema, (track) => readTrack(track, storedTracks.find(({ id }) => id === track.id)), 'tracks is a list of { id, title, line, sessionId } or { id, close: true }');
  if ('error' in tracks) return tracks;
  const suggestions = readSuggestions(input.suggestions);
  if ('error' in suggestions) return suggestions;
  if (suggestions.value.length > DIGEST_LIMITS.suggestions) return { error: `suggestions takes at most ${DIGEST_LIMITS.suggestions} items; keep only what matters most` };
  const givesSuggestions = input.suggestions !== undefined && input.suggestions !== null;
  return { changes: { questions: questions.value, tracks: tracks.value, suggestions: givesSuggestions ? suggestions.value : null } };
};

const withChange = <Item extends { id: string }>(items: readonly Item[], next: Item) => (
  items.some(({ id }) => id === next.id) ? items.map((item) => (item.id === next.id ? next : item)) : [...items, next]
);

export interface AppliedDigest {
  digest: LeadDigest;
  answered: string[] | null;
  answeredRemoved: string[];
  droppedSuggestions: string[];
}

const sameCard = (left: Omit<LeadQuestion, 'at'>, right: Omit<LeadQuestion, 'at'>) => (
  left.title === right.title && left.about === right.about && left.question === right.question
  && left.recommended === right.recommended && left.sessionId === right.sessionId && left.directionId === right.directionId
  && left.options.length === right.options.length
  && left.options.every((option, index) => option.label === right.options[index]?.label && option.effect === right.options[index]?.effect)
);

export const applyDigestChanges = (lead: Pick<Lead, 'digest' | 'answered' | 'dismissed'>, changes: DigestChanges, at: number): AppliedDigest | { error: string } => {
  const stored = lead.digest;
  const isAnswered = answeredTest(lead);
  let questions = stored?.questions ?? [];
  for (const next of changes.questions) {
    if ('close' in next) {
      questions = questions.filter(({ id }) => id !== next.id);
      continue;
    }
    const { generated, ...change } = next;
    if (generated) {
      if (questions.some(card => !isAnswered(card) && sameCard(card, change))) continue;
      let suffix = 1;
      while (questions.some(card => card.id === change.id && !isAnswered(card))) change.id = `${next.id}-${suffix++}`;
    }
    const previous = questions.find(({ id }) => id === change.id);
    const keepsRevision = previous && !isAnswered(previous) && sameCard(previous, change);
    questions = withChange(questions, { ...change, at: keepsRevision ? previous.at : at });
  }
  const answeredRemoved = questions.filter(isAnswered).map(({ id }) => id);
  questions = questions.filter((question) => !isAnswered(question));
  const storedKeys = new Set(questions.map(answeredKey));
  const answered = (lead.answered ?? []).filter((entry) => storedKeys.has(entry));
  if (questions.length > DIGEST_LIMITS.questions) return { error: `That would leave ${questions.length} open questions; the queue takes at most ${DIGEST_LIMITS.questions}. Close the ones that no longer need the user` };

  let tracks = stored?.tracks ?? [];
  for (const change of changes.tracks) {
    if (!('close' in change)) {
      tracks = withChange(tracks, change);
      continue;
    }
    tracks = tracks.filter(({ id }) => id !== change.id);
  }
  if (tracks.length > TRACKS_REFUSED) return { error: `That would leave ${tracks.length} tracks; the digest takes at most ${TRACKS_REFUSED}. Close the finished ones: ${tracks.map(({ id }) => id).join(', ')}` };

  const refused = new Set((lead.dismissed ?? []).map(sameText));
  const offered = changes.suggestions ?? stored?.suggestions ?? [];
  const digest: LeadDigest = {
    questions, tracks, suggestions: offered.filter((item) => !refused.has(sameText(item))), updatedAt: at,
  };
  if (stored?.news) digest.news = stored.news;
  return {
    digest,
    answered: answered.length === (lead.answered ?? []).length ? null : answered,
    answeredRemoved,
    droppedSuggestions: (changes.suggestions ?? []).filter((item) => refused.has(sameText(item))),
  };
};

export const digestForLead = ({ questions, suggestions, updatedAt }: LeadDigest) => ({ questions, suggestions, updatedAt });

type LeadDigestPatch = { digest: LeadDigest & { needsYou: null; now: null }; answered?: string[] };

export const digestPatch = ({ digest, answered }: Pick<AppliedDigest, 'digest' | 'answered'>) => {
  const lead: LeadDigestPatch = { digest: { ...digest, needsYou: null, now: null } };
  if (answered) lead.answered = answered;
  return { openchamber: { lead } };
};

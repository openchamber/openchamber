import { z } from 'zod';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionMetadata as KnowledgeSessionMetadata } from '../session-knowledge/contracts.js';

export const DIGEST_LIMITS = Object.freeze({
  questions: 12,
  strands: 12,
  news: 30,
  suggestions: 3,
  title: 120,
  aboutMin: 40,
  about: 800,
  question: 300,
  optionsMin: 2,
  options: 5,
  label: 60,
  effect: 200,
  strandTitle: 60,
  strandLine: 200,
  newsLine: 400,
  suggestion: 300,
});

const DIGEST_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const optionSchema = z.object({ label: z.string(), effect: z.string().optional().catch(undefined) });

const questionSchema = z.object({
  id: z.string(),
  title: z.string(),
  about: z.string(),
  question: z.string(),
  options: z.array(optionSchema).catch([]),
  recommended: z.string().optional().catch(undefined),
  sessionId: z.string().optional().catch(undefined),
  at: z.number().finite(),
});

const strandSchema = z.object({ id: z.string(), title: z.string(), line: z.string(), sessionId: z.string().optional().catch(undefined) });

const newsSchema = z.object({ text: z.string(), at: z.number().finite() });

export type LeadQuestion = z.infer<typeof questionSchema>;
export type LeadStrand = z.infer<typeof strandSchema>;
export type LeadNews = z.infer<typeof newsSchema>;

export type LeadDigest = {
  questions: LeadQuestion[];
  strands: LeadStrand[];
  news: LeadNews[];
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
  strands: z.array(strandSchema).optional().catch(undefined),
  needsYou: z.array(lineQuestionSchema).catch([]),
  now: z.array(z.string()).catch([]),
  news: z.array(z.union([z.string().transform((text) => ({ text, at: undefined })), newsSchema])).catch([]),
  suggestions: z.array(z.string()).catch([]),
  updatedAt: z.number().finite(),
}).transform(({ questions, strands, needsYou, now, news, suggestions, updatedAt }): LeadDigest => ({
  questions: questions ?? needsYou.map(({ question, options, recommended }): LeadQuestion => {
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
  }),
  strands: strands ?? now.map((line, index) => ({ id: `s-${index + 1}`, title: '', line })),
  news: news.map(({ text, at }) => ({ text, at: at ?? updatedAt })),
  suggestions,
  updatedAt,
}));

export const leadMarkSchema = z.object({
  at: z.number().finite(),
});

const leadSchema = leadMarkSchema.extend({
  digest: digestSchema.optional().catch(undefined),
  dismissed: z.array(z.string()).catch([]).optional(),
  answered: z.array(z.string()).catch([]).optional(),
});

const metadataSchema = z.object({ openchamber: z.object({ lead: leadSchema }) });

export type Lead = z.infer<typeof leadSchema>;

export const readLead = (metadata: SessionMetadata | KnowledgeSessionMetadata | null | undefined): Lead | null => metadataSchema.safeParse(metadata).data?.openchamber.lead ?? null;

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

export const DIGEST_SECTIONS = ['questions', 'strands', 'news', 'suggestions'] as const;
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

const overLimit = (what: string, text: string, limit: number) => (text.length > limit
  ? `${what} is ${text.length} characters; the limit is ${limit}: "${text.slice(0, 60)}…"`
  : null);

const readLines = (value: SectionInput, name: 'news' | 'suggestions', limit: number): Parsed<string[]> => {
  const list = z.array(z.string()).safeParse(listOf(value));
  if (!list.success) return { error: `${name} must be a list of strings` };
  const items = list.data.map(cleanLine).filter(Boolean);
  const long = items.map((item) => overLimit(`A line of ${name}`, item, limit)).find(Boolean);
  return long ? { error: long } : { value: items };
};

const optionalText = z.string().nullish();
const closeInputSchema = z.object({ id: z.string(), close: z.literal(true) });
const optionInputSchema = z.union([
  z.string().transform((label) => ({ label, effect: undefined })),
  z.object({ label: z.string(), effect: optionalText }),
]);
const questionInputSchema = z.union([closeInputSchema, z.object({
  id: z.string(),
  title: optionalText,
  about: optionalText,
  question: optionalText,
  options: z.array(optionInputSchema).nullish(),
  recommended: optionalText,
  sessionId: optionalText,
})]);
const strandInputSchema = z.union([closeInputSchema, z.object({ id: z.string(), title: optionalText, line: optionalText, sessionId: optionalText })]);

type Close = z.infer<typeof closeInputSchema>;
export type QuestionChange = Close | Omit<LeadQuestion, 'at'>;
export type StrandChange = Close | LeadStrand;

const invalidId = (id: string) => (DIGEST_ID.test(id) ? null : `"${id.slice(0, 60)}" is not an id: use lowercase letters, digits and hyphens, at most 40`);

const readQuestion = (input: z.infer<typeof questionInputSchema>): Parsed<QuestionChange> => {
  if ('close' in input) return { value: input };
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
  if (options.size < DIGEST_LIMITS.optionsMin) return { error: `${name} needs at least ${DIGEST_LIMITS.optionsMin} options the user can pick, each { label, effect }` };
  if (options.size > DIGEST_LIMITS.options) return { error: `${name} takes at most ${DIGEST_LIMITS.options} options` };
  const long = [
    overLimit(`The title of ${name.toLowerCase()}`, title, DIGEST_LIMITS.title),
    overLimit(`The about of ${name.toLowerCase()}`, about, DIGEST_LIMITS.about),
    overLimit(`The question of ${name.toLowerCase()}`, question, DIGEST_LIMITS.question),
    ...[...options.values()].flatMap(({ label, effect }) => [
      overLimit(`An option label of ${name.toLowerCase()}`, label, DIGEST_LIMITS.label),
      overLimit(`An option effect of ${name.toLowerCase()}`, effect ?? '', DIGEST_LIMITS.effect),
    ]),
  ].find(Boolean);
  if (long) return { error: long };
  const recommended = cleanLine(input.recommended);
  if (recommended && !options.has(recommended)) return { error: `${name}: recommended must be one of its option labels, word for word: "${recommended.slice(0, 40)}"` };
  const sessionId = cleanLine(input.sessionId);
  const value: Omit<LeadQuestion, 'at'> = { id: input.id, title, about, question, options: [...options.values()] };
  if (recommended) value.recommended = recommended;
  if (sessionId) value.sessionId = sessionId;
  return { value };
};

const readStrand = (input: z.infer<typeof strandInputSchema>): Parsed<StrandChange> => {
  if ('close' in input) return { value: input };
  const title = cleanLine(input.title);
  const line = cleanLine(input.line);
  if (!title) return { error: `Strand ${input.id} has no title: name the work in plain words` };
  if (!line) return { error: `Strand ${input.id} has no line: one plain line saying where it stands` };
  const long = overLimit(`The title of strand ${input.id}`, title, DIGEST_LIMITS.strandTitle) ?? overLimit(`The line of strand ${input.id}`, line, DIGEST_LIMITS.strandLine);
  if (long) return { error: long };
  const sessionId = cleanLine(input.sessionId);
  const value: LeadStrand = { id: input.id, title, line };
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
  strands: StrandChange[];
  news: string[];
  suggestions: string[] | null;
}

export const parseDigestInput = (input: DigestInput): { changes: DigestChanges } | { error: string } => {
  const questions = readChanges(input.questions, questionInputSchema, readQuestion, 'questions is a list of { id, title, about, question, options: [{ label, effect }], recommended, sessionId } or { id, close: true }');
  if ('error' in questions) return questions;
  const strands = readChanges(input.strands, strandInputSchema, readStrand, 'strands is a list of { id, title, line, sessionId } or { id, close: true }');
  if ('error' in strands) return strands;
  const news = readLines(input.news, 'news', DIGEST_LIMITS.newsLine);
  if ('error' in news) return news;
  const suggestions = readLines(input.suggestions, 'suggestions', DIGEST_LIMITS.suggestion);
  if ('error' in suggestions) return suggestions;
  if (suggestions.value.length > DIGEST_LIMITS.suggestions) return { error: `suggestions takes at most ${DIGEST_LIMITS.suggestions} items; keep only what matters most` };
  const givesSuggestions = input.suggestions !== undefined && input.suggestions !== null;
  return { changes: { questions: questions.value, strands: strands.value, news: news.value, suggestions: givesSuggestions ? suggestions.value : null } };
};

const openIds = (items: readonly { id: string }[]) => items.map(({ id }) => id).join(', ') || 'none';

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
  && left.recommended === right.recommended && left.sessionId === right.sessionId
  && left.options.length === right.options.length
  && left.options.every((option, index) => option.label === right.options[index]?.label && option.effect === right.options[index]?.effect)
);

export const applyDigestChanges = (lead: Pick<Lead, 'digest' | 'answered' | 'dismissed'>, changes: DigestChanges, at: number): AppliedDigest | { error: string } => {
  const stored = lead.digest;
  const isAnswered = answeredTest(lead);
  let questions = stored?.questions ?? [];
  for (const change of changes.questions) {
    const previous = questions.find(({ id }) => id === change.id);
    if ('close' in change) {
      if (!previous) return { error: `There is no question ${change.id}. Open questions: ${openIds(questions.filter((question) => !isAnswered(question)))}` };
      questions = questions.filter(({ id }) => id !== change.id);
      continue;
    }
    const keepsRevision = previous && !isAnswered(previous) && sameCard(previous, change);
    questions = withChange(questions, { ...change, at: keepsRevision ? previous.at : at });
  }
  const answeredRemoved = questions.filter(isAnswered).map(({ id }) => id);
  questions = questions.filter((question) => !isAnswered(question));
  const storedKeys = new Set(questions.map(answeredKey));
  const answered = (lead.answered ?? []).filter((entry) => storedKeys.has(entry));
  if (questions.length > DIGEST_LIMITS.questions) return { error: `That would leave ${questions.length} open questions; the queue takes at most ${DIGEST_LIMITS.questions}. Close the ones that no longer need the user` };

  let strands = stored?.strands ?? [];
  for (const change of changes.strands) {
    if (!('close' in change)) {
      strands = withChange(strands, change);
      continue;
    }
    if (!strands.some(({ id }) => id === change.id)) return { error: `There is no strand ${change.id}. Strands in the digest: ${openIds(strands)}` };
    strands = strands.filter(({ id }) => id !== change.id);
  }
  if (strands.length > DIGEST_LIMITS.strands) return { error: `That would leave ${strands.length} strands; the digest takes at most ${DIGEST_LIMITS.strands}. Close the finished ones` };

  const news = [...(stored?.news ?? [])];
  const known = new Set(news.map(({ text }) => sameText(text)));
  for (const text of changes.news) {
    if (known.has(sameText(text))) continue;
    known.add(sameText(text));
    news.push({ text, at });
  }

  const refused = new Set((lead.dismissed ?? []).map(sameText));
  const offered = changes.suggestions ?? stored?.suggestions ?? [];
  return {
    digest: { questions, strands, news: news.slice(-DIGEST_LIMITS.news), suggestions: offered.filter((item) => !refused.has(sameText(item))), updatedAt: at },
    answered: answered.length === (lead.answered ?? []).length ? null : answered,
    answeredRemoved,
    droppedSuggestions: (changes.suggestions ?? []).filter((item) => refused.has(sameText(item))),
  };
};

type LeadDigestPatch = { digest: LeadDigest & { needsYou: null; now: null }; answered?: string[] };

export const digestPatch = ({ digest, answered }: Pick<AppliedDigest, 'digest' | 'answered'>) => {
  const lead: LeadDigestPatch = { digest: { ...digest, needsYou: null, now: null } };
  if (answered) lead.answered = answered;
  return { openchamber: { lead } };
};

import { z } from 'zod';

import { LEAD_NO_COLOR, resolveLeadAvatar, type LeadAvatar } from '@/lib/leadAvatar';
import { parseMetadata } from '@/lib/metadataParse';
import type { Metadata, Session } from '@/lib/opencode/model';

const optionSchema = z.object({ label: z.string(), effect: z.string().optional().catch(undefined) });

const questionSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  about: z.string().catch(''),
  question: z.string().catch(''),
  options: z.array(optionSchema).catch([]),
  recommended: z.string().optional().catch(undefined),
  sessionId: z.string().optional().catch(undefined),
  at: z.number().finite(),
});

export type LeadQuestion = z.infer<typeof questionSchema>;

const trackSchema = z.object({
  id: z.string(),
  title: z.string().catch(''),
  line: z.string().catch(''),
  sessionId: z.string().optional().catch(undefined),
});

type LeadTrack = z.infer<typeof trackSchema>;

const questionBeforeCardsSchema = z.union([
  z.string().transform((question) => ({ question, options: new Array<string>(), recommended: undefined })),
  z.object({ question: z.string(), options: z.array(z.string()).catch([]), recommended: z.string().optional().catch(undefined) }),
]);

const textHash = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

const questionFromBeforeCards = ({ question, options, recommended }: z.infer<typeof questionBeforeCardsSchema>, at: number): LeadQuestion => (
  { id: `q-${textHash(question)}`, title: question, about: '', question: '', options: options.map((label) => ({ label })), recommended, sessionId: undefined, at }
);

const digestSchema = z.object({
  questions: z.array(questionSchema).optional().catch(undefined),
  needsYou: z.array(questionBeforeCardsSchema).optional().catch(undefined),
  tracks: z.array(trackSchema).optional().catch(undefined),
  now: z.array(z.string()).optional().catch(undefined),
  suggestions: z.array(z.string()).catch([]),
  updatedAt: z.number().finite(),
}).transform(({ questions, needsYou, tracks, now, suggestions, updatedAt }) => ({
  questions: questions ?? (needsYou ?? []).map((item) => questionFromBeforeCards(item, updatedAt)),
  tracks: tracks ?? (now ?? []).map((line, index): LeadTrack => ({ id: `s-${index + 1}`, title: '', line, sessionId: undefined })),
  suggestions,
  updatedAt,
}));

type LeadDigest = z.output<typeof digestSchema>;

const leadSchema = z.object({
  openchamber: z.object({
    lead: z.object({
      at: z.number().finite(),
      summary: z.object({ sessionId: z.string(), text: z.string().trim().min(1), at: z.number().int().nonnegative().max(8640000000000000) }).optional().catch(undefined),
      digest: digestSchema.optional().catch(undefined),
      dismissed: z.array(z.string()).optional().catch(undefined),
      answered: z.array(z.string()).optional().catch(undefined),
      avatar: z.object({ icon: z.string(), color: z.string().optional().catch(undefined) }).optional().catch(undefined),
    }),
  }),
});

const DISMISSED_LIMIT = 20;

export const LEAD_ANSWER_METADATA_KEY = 'openchamberLeadAnswer';

const answerSchema = z.object({
  id: z.string().optional(),
  at: z.number().finite().optional(),
  question: z.string(),
  answer: z.string().optional(),
  note: z.string().optional(),
}).refine((entry) => Boolean(entry.answer || entry.note));

type LeadAnswer = z.infer<typeof answerSchema>;

type LeadSuggestionReply = { item: string; accepted: boolean };

export type LeadReply = { answers: LeadAnswer[]; suggestions: LeadSuggestionReply[] };

const replyFromBeforeBatchingSchema = z.object({ question: z.string(), answer: z.string() })
  .transform((answer): LeadReply => ({ answers: [answer], suggestions: [] }));

export const leadReplySchema = z.union([
  replyFromBeforeBatchingSchema,
  z.object({
    answers: z.array(answerSchema),
    suggestions: z.array(z.object({ item: z.string(), accepted: z.boolean() })),
  }),
]);

const quoteList = (items: string[]) => items.map((item) => `- ${item}`).join('\n');

const answerLines = ({ question, answer, note }: LeadAnswer): string => [
  `- Question: ${question}`,
  answer ? `  Picked: ${answer}` : '  No option picked.',
  ...(note ? [`  Their note: ${note}`] : []),
].join('\n');

export const leadReplyText = ({ answers, suggestions }: LeadReply): string => {
  const accepted = suggestions.filter((entry) => entry.accepted).map((entry) => entry.item);
  const declined = suggestions.filter((entry) => !entry.accepted).map((entry) => entry.item);
  const sections = ['The user replied to your digest.'];
  if (answers.length > 0) sections.push(`Answers to your questions:\n${answers.map(answerLines).join('\n')}`);
  if (accepted.length > 0) {
    sections.push('Suggestions the user accepted. They join your queue: take them up in the order you planned, once they fit,'
      + ` and keep the work in progress going first.\n${quoteList(accepted)}`);
  }
  if (declined.length > 0) sections.push(`Suggestions the user declined. Drop them and do not offer them again.\n${quoteList(declined)}`);
  if (answers.length > 0) sections.push('The answered questions have left the queue in your digest.');
  return sections.join('\n\n');
};

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

const readLead = (metadata: Metadata | undefined) => parseMetadata(leadSchema, metadata).data?.openchamber.lead ?? null;

const readSessionLead = (session: Pick<Session, 'metadata' | 'parentID'> | null | undefined) => (session?.parentID ? null : readLead(session?.metadata));

export const isLeadSession = (session: Session | null | undefined): boolean => readSessionLead(session) !== null;

export const getLeadSummary = (session: Session | undefined) => {
  const lead = readSessionLead(session);
  const summary = lead?.summary;
  return summary && summary.sessionId === session?.id && summary.at >= lead.at ? summary : undefined;
};

export const getLeadMarkAt = (session: Session | null | undefined): number | null => readSessionLead(session)?.at ?? null;

export type SessionLeadAvatar = LeadAvatar & { at: number; directory: string };

export const getLeadAvatar = (session: Session | null | undefined): SessionLeadAvatar | null => {
  const lead = readSessionLead(session);
  return lead && session ? { ...resolveLeadAvatar(lead.at, lead.avatar), at: lead.at, directory: session.directory } : null;
};

export const answeredQuestionKey = ({ id, at }: Pick<LeadQuestion, 'id' | 'at'>): string => `${id}@${at}`;

const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

export const getLeadDigest = (session: Pick<Session, 'metadata' | 'parentID'> | null | undefined): LeadDigest | null => {
  const lead = readSessionLead(session);
  const digest = lead?.digest;
  if (!digest) return null;
  const dismissed = new Set((lead.dismissed ?? []).map(sameText));
  const answered = new Set(lead.answered ?? []);
  const visible = {
    ...digest,
    questions: digest.questions.filter((item) => !answered.has(answeredQuestionKey(item))),
    suggestions: digest.suggestions.filter((item) => !dismissed.has(sameText(item))),
  };
  if (visible.questions.length + visible.tracks.length + visible.suggestions.length === 0) return null;
  return visible;
};

export const hasOpenLeadQuestion = (session: Pick<Session, 'metadata' | 'parentID' | 'time'> | null | undefined): boolean => (
  (getLeadDigest(session)?.questions.length ?? 0) > 0 && session?.time.archived === undefined
);

const storedLead = (metadata: Metadata) => {
  const namespace = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  return { namespace, stored: z.record(z.string(), z.json()).safeParse(namespace.lead).data ?? {} };
};

const reportSchema = z.object({
  openchamber: z.object({
    report: z.object({
      state: z.enum(['done', 'waiting', 'needs-decision', 'failed']),
      summary: z.string().catch(''),
      waitingFor: z.string().optional().catch(undefined),
      minutes: z.number().finite().positive().optional().catch(undefined),
      question: z.string().optional().catch(undefined),
      at: z.number().finite(),
    }),
  }),
});

type SessionReport = z.infer<typeof reportSchema>['openchamber']['report'];

export const readSessionReport = (session: Session | null | undefined): SessionReport | null => (
  parseMetadata(reportSchema, session?.metadata).data?.openchamber.report ?? null
);

export const withDismissedSuggestions = (metadata: Metadata, items: readonly string[]): Metadata => {
  const lead = readLead(metadata);
  if (!lead) return metadata;
  const { namespace, stored } = storedLead(metadata);
  const added = new Set(items.map(sameText));
  const dismissed = [...(lead.dismissed ?? []).filter((entry) => !added.has(sameText(entry))), ...items].slice(-DISMISSED_LIMIT);
  return { ...metadata, openchamber: { ...namespace, lead: { ...stored, dismissed } } };
};

export const withLeadAvatar = (metadata: Metadata, at: number, avatar: LeadAvatar): Metadata => {
  if (readLead(metadata)?.at !== at) return metadata;
  const { namespace, stored } = storedLead(metadata);
  return { ...metadata, openchamber: { ...namespace, lead: { ...stored, avatar: { icon: avatar.icon, color: avatar.color ?? LEAD_NO_COLOR } } } };
};

export const newLeadMarker = (now: number) => ({ at: now });

export const withSessionLead = (metadata: Metadata, lead: boolean, now: number): Metadata => {
  const namespace = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  if (lead) {
    if (readLead(metadata)) return metadata;
    return { ...metadata, openchamber: { ...namespace, lead: newLeadMarker(now) } };
  }
  if (!readLead(metadata)) return metadata;
  const rest = { ...namespace };
  delete rest.lead;
  return { ...metadata, openchamber: rest };
};

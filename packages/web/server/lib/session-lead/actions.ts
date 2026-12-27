import { z } from 'zod';
import { parseGuestIconRef } from '@openchamber/sdk';
import { BRIEF_MAX_LENGTH, BRIEF_REFUSED_LENGTH, briefFill, briefForDisplay, changeStrands, holdsStrandsSection, readBriefDocument, writeBriefDocument } from './brief-document.js';
import { answeredAfter, applyDigestChanges, DIGEST_SECTIONS, digestForLead, digestPatch, LEAD_BOT_KEYS, LEAD_COLOR_KEYS, LEAD_HEX_COLOR, LEAD_NO_COLOR, openDigest, parseDigestInput, readLead, sectionInputSchema } from './metadata.js';
import type { AppliedDigest, LeadDigest } from './metadata.js';
import type { createDirections } from './directions.js';
import type { MetadataDecider, SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { LeadBriefStore } from './brief-store.js';
import { decisionInput, pageInput, replySchema, type LeadJournal } from './journal.js';
import { answeredKey } from './metadata.js';
import { cardAnchor } from './publication.js';
import type { createLeadOverview, OverviewLocale } from './overview.js';
import type { createStrategy } from './strategy.js';
import type { createTeamStatus } from './team-status.js';
import type { BudgetRuntime } from '../budgets/runtime.js';
import type { LandingRuntime } from '../landing/runtime.js';
import type { UserBoard } from '../work-board/user-board.js';
import type { WorkBoard } from '../work-board/board.js';
import type { createPoolStore } from '../pools/store.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';

type Projection = ReturnType<ReturnType<typeof createLeadOverview>['overview']> & {
  strategy: ReturnType<ReturnType<typeof createStrategy>['state']>;
} | { direction: unknown };

interface LeadSession {
  id: string;
  metadata: SessionMetadata | null | undefined;
  directory: string;
}

export interface LeadActionDependencies {
  board: WorkBoard;
  landing: LandingRuntime['execute'];
  budget: BudgetRuntime['execute'];
  userBoard: UserBoard;
  setCap: BudgetRuntime['setCap'];
  readPool: ReturnType<typeof createPoolStore>['details'];
  readTeam: ReturnType<typeof createTeamStatus>;
  journal: LeadJournal;
  directions: ReturnType<typeof createDirections>;
  changedOverview: (owner: string) => void;
  changedBrief: (owner: string) => void;
  answerAdmitted: (sessionId: string, directory: string, messageId: string) => Promise<boolean>;
  overview: (sessionId: string, digest?: LeadDigest, before?: number, compact?: boolean, directionId?: string, locale?: OverviewLocale) => Projection | Promise<Projection>;
  refreshOverview: (sessionId: string, directory: string, digest?: LeadDigest, compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
  strategy: (sessionId: string, directory: string, enabled: boolean, digest?: LeadDigest, compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
  getSession: (sessionId: string) => Promise<LeadSession | null>;
  updateMetadata: (sessionId: string, decide: MetadataDecider, directory: string) => Promise<{ changed: boolean }>;
  hasAvailableIcon: (extensionId: string, packId: string, iconId: string) => Promise<boolean>;
  briefs: Pick<LeadBriefStore, 'pathOf' | 'read' | 'write'>;
  handOver: (sessionId: string, leadId: string) => Promise<{ sessionId: string; leadId: string }>;
  createError: (message: string, status: number) => Error;
  now?: () => number;
}

type LeadActionInput = Pick<ControlInput, 'landing' | 'cap' | 'lists' | 'budget' | 'item' | 'judged' | 'compact' | 'locale' | 'poolId' | 'key' | 'selectedKey' | 'brief' | 'edits' | 'strands' | 'tracks' | 'questions' | 'news' | 'suggestions' | 'sessionId' | 'leadId' | 'add' | 'remove' | 'at' | 'icon' | 'color' | 'topic' | 'decision' | 'reason' | 'supersedes' | 'directionId' | 'before' | 'messageId' | 'reply' | 'confirm'>;

type DigestWriteOutcome = { applied: AppliedDigest | { error: string } | null };
type AnswerWriteOutcome = { answered: string[] | null };

type SavedDigest = {
  sessionId: string;
  saved: true;
  questions: string[];
  tracks: string[];
  news: number;
  answeredRemoved?: string[];
  droppedFromSuggestions?: string[];
  note?: string;
};

const editSchema = z.object({ find: z.string().min(1), replace: z.string() });
const strandSchema = z.union([z.object({ id: z.string(), text: z.string(), close: z.literal(false).optional() }).transform(({ id, text }) => ({ id, text })), z.object({ id: z.string(), close: z.literal(true) })]);
const listOrJson = <Item extends z.ZodType>(item: Item) => z.union([
  z.array(item),
  z.string().transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'not a JSON list' });
      return z.NEVER;
    }
  }).pipe(z.array(item)),
]);
const briefInputSchema = z.object({ brief: z.string().optional(), edits: listOrJson(editSchema).optional(), strands: listOrJson(strandSchema).optional() });
const handoverInputSchema = z.object({ sessionId: z.string().min(1), leadId: z.string().min(1) });
const answerInputSchema = z.object({
  sessionId: z.string().min(1), add: z.array(z.string()).optional(), remove: z.array(z.string()).optional(),
  messageId: z.string().min(1).optional(), reply: replySchema.optional(), confirm: z.literal(true).optional(),
});
const avatarInputSchema = z.object({
  sessionId: z.string().min(1),
  at: z.number().finite(),
  icon: z.string(),
  color: z.union([z.enum(LEAD_COLOR_KEYS), z.string().regex(LEAD_HEX_COLOR).transform((hex) => hex.toLowerCase())]).nullable(),
});
const digestInputSchema = z.object({ questions: sectionInputSchema, tracks: sectionInputSchema, news: sectionInputSchema, suggestions: sectionInputSchema });
const overviewLocaleSchema = z.string().max(64).optional();

const BRIEF_FIELDS = briefInputSchema.keyof().options;
const DIGEST_FIELD_HINTS = new Map(Object.entries({
  needsYou: 'What needs the user goes in questions, a card each: { id, title, about, question, options, recommended }.',
  now: 'A line per piece of work goes in tracks: { id, title, line, sessionId }.',
  strands: 'Digest rows go in tracks. strands belongs to lead.brief.',
}));
const CALL_FIELDS = ['action', 'sessionId', 'directory', 'projectId'];
const placeholderSchema = z.union([z.undefined(), z.null(), z.literal(false), z.literal(''), z.array(z.unknown()).length(0), z.strictObject({})]);

export const leadFieldError = (action: string, input: LeadActionInput) => {
  if (action !== 'lead.brief' && action !== 'lead.digest' && action !== 'lead.decisions') return null;
  const fields = action === 'lead.decisions' ? [...decisionInput.keyof().options, 'before'] : action === 'lead.brief' ? BRIEF_FIELDS : DIGEST_SECTIONS;
  const unknown = Object.entries(input)
    .filter(([name, value]) => {
      if (action === 'lead.digest' && name === 'strands') return value !== undefined;
      return !fields.some((field) => field === name) && !CALL_FIELDS.includes(name) && !placeholderSchema.safeParse(value).success;
    })
    .map(([name]) => name);
  if (unknown.length === 0) return null;
  const moved = action === 'lead.digest' && unknown.some((name) => DIGEST_FIELD_HINTS.has(name))
    ? ` ${unknown.flatMap((name) => DIGEST_FIELD_HINTS.get(name) ?? []).join(' ')}`
    : '';
  return `${action} has no ${unknown.join(', ')}; it takes ${fields.join(', ')}.${moved} Nothing was saved.`;
};

const READ_FIRST = 'Read the brief with lead.brief and no arguments, then edit what it says now. Nothing was saved.';

const applyEdits = (body: string, edits: readonly z.infer<typeof editSchema>[]): { body: string } | { error: string } => {
  let result = body;
  for (const [index, edit] of edits.entries()) {
    const first = result.indexOf(edit.find);
    if (first === -1) return { error: `Edit ${index + 1}: its find text is not in the brief. ${READ_FIRST}` };
    if (result.indexOf(edit.find, first + 1) !== -1) return { error: `Edit ${index + 1}: its find text appears more than once; include more of the surrounding text. Nothing was saved.` };
    result = result.slice(0, first) + edit.replace + result.slice(first + edit.find.length);
  }
  return { body: result };
};

export const createLeadActions = ({ board, userBoard, setCap, landing, budget, getSession, updateMetadata, hasAvailableIcon, briefs, handOver, createError, journal, answerAdmitted, overview, readPool, readTeam, refreshOverview, strategy, directions, changedOverview, changedBrief, now = Date.now }: LeadActionDependencies) => {
  const oneBriefWriteAtATime = createKeyedSerializer();
  const requireLead = async (sessionId: string | null) => {
    if (!sessionId) throw createError('Call this from the lead session itself', 400);
    const session = await getSession(sessionId);
    if (!session) throw createError(`Session not found: ${sessionId}`, 404);
    if (!readLead(session.metadata)) {
      throw createError('This session is not a lead. Only the user makes an existing session a lead, from its menu.', 409);
    }
    return session;
  };

  const nextBrief = (stored: string | null, input: z.infer<typeof briefInputSchema>) => {
    if (input.brief !== undefined && input.edits !== undefined) throw createError('Send either brief, the whole text, or edits, not both. Nothing was saved.', 400);
    if (stored === null && input.brief === undefined) throw createError('There is no brief yet to change. Write it with brief first. Nothing was saved.', 409);
    const current = readBriefDocument(stored ?? '');
    const edited = input.brief === undefined ? applyEdits(current.free, input.edits ?? []) : { body: input.brief };
    if ('error' in edited) throw createError(edited.error, 409);
    const free = edited.body.trim();
    if (!free) throw createError('That would leave the brief empty; there is nothing to clear it with. Nothing was saved.', 400);
    if (holdsStrandsSection(free)) throw createError('brief and edits change the text above the strands; the strands stay as they are. Leave the Strands section out and change it with strands. Nothing was saved.', 400);
    const changed = changeStrands(current.strands, input.strands ?? []);
    if ('error' in changed) throw createError(`${changed.error}. Nothing was saved.`, 409);
    return { document: { free, strands: changed.strands }, changed: changed.changed };
  };

  const brief = async (sessionId: string | null, input: LeadActionInput) => {
    const parsed = briefInputSchema.safeParse(input);
    if (!parsed.success) throw createError('brief is the goal, outcomes and rules as markdown text; edits is a list of { find, replace }; strands is a list of { id, text } or { id, close: true }. Nothing was saved.', 400);
    const session = await requireLead(sessionId);
    const { brief: whole, edits, strands } = parsed.data;
    if (whole === undefined && edits === undefined && strands === undefined) {
      const stored = await briefs.read(session.id);
      if (stored === null) return { sessionId: session.id, brief: '', limit: BRIEF_MAX_LENGTH, empty: true };
      const document = readBriefDocument(stored);
      return { sessionId: session.id, brief: document.free, strands: document.strands, ...briefFill(document), empty: false, file: briefs.pathOf(session.id) };
    }
    return oneBriefWriteAtATime(session.id, async () => {
      const existing = await briefs.read(session.id);
      const { document, changed } = nextBrief(existing, parsed.data);
      const body = writeBriefDocument(document);
      if (body.length > BRIEF_REFUSED_LENGTH) {
        throw createError(`The brief would be ${body.length} characters; the limit is ${BRIEF_MAX_LENGTH}. Close finished strands and condense the rest: rules and outcomes, not history. Nothing was saved.`, 400);
      }
      await briefs.write(session.id, `${body}\n`);
      changedBrief?.(session.id);
      if (existing === null && document.free.trim()) journal?.rememberObjective(session.id, document.free);
      const saved = { sessionId: session.id, saved: true, ...briefFill(document), file: briefs.pathOf(session.id) };
      return strands === undefined ? saved : { ...saved, strands: changed };
    });
  };

  const digest = async (sessionId: string | null, input: LeadActionInput, messageId?: string) => {
    const fields = digestInputSchema.safeParse(input);
    if (!fields.success) throw createError('questions, tracks, news and suggestions are lists. Nothing was saved.', 400);
    const session = await requireLead(sessionId);
    const lead = readLead(session.metadata);
    if (DIGEST_SECTIONS.every((name) => fields.data[name] === undefined || fields.data[name] === null)) {
      const open = lead ? openDigest(lead) : undefined;
      const reports = journal?.database().all(`SELECT id AS reportId,json_extract(body,'$.sessionId') AS sessionId,
        json_extract(body,'$.machineId') AS machineId,json_extract(body,'$.assignment.id') AS assignmentId,
        json_extract(body,'$.at') AS at FROM lead_facts WHERE owner=? AND json_extract(body,'$.source')='session'
        ORDER BY sequence DESC LIMIT 40`, [session.id]);
      const result = { sessionId: session.id, empty: !open, digest: open ? digestForLead(open) : null };
      return reports?.length ? { ...result, reports } : result;
    }
    if (await briefs.read(session.id) === null) {
      throw createError('This lead has no brief yet. Write the brief with lead.brief first, then send the digest again. Nothing was saved.', 409);
    }
    const parsed = parseDigestInput(fields.data, lead?.digest?.tracks);
    if ('error' in parsed) throw createError(`${parsed.error}. Nothing was saved.`, 400);
    const outcome: DigestWriteOutcome = { applied: null };
    let previous = lead?.digest;
    directions?.validate(session.id, previous, parsed.changes);
    const { changed } = await updateMetadata(session.id, (current) => {
      const stored = readLead(current);
      if (!stored || stored.at !== lead?.at) return null;
      previous = stored.digest;
      const applied = applyDigestChanges(stored, parsed.changes, now());
      outcome.applied = applied;
      return 'error' in applied ? null : digestPatch(applied);
    }, session.directory);
    const written = outcome.applied;
    if (written && 'error' in written) throw createError(`${written.error}. Nothing was saved.`, 409);
    if (!changed || !written) throw createError('The user turned this session back into an ordinary one just now. Nothing was saved.', 409);
    directions?.save(session.id, previous, parsed.changes.tracks, written.digest.updatedAt);
    if (parsed.changes.tracks.length) changedOverview?.(session.id);
    if (messageId && lead) {
      const known = new Set(previous?.questions.map(answeredKey));
      for (const key of written.digest.questions.map(answeredKey)) {
        if (!known.has(key)) journal.stagePublication(session.id, cardAnchor(messageId, key), lead.at);
      }
    }
    const notes = [
      written.answeredRemoved.length > 0 ? 'The user answered the questions in answeredRemoved, so they left the queue; their answers reached you in a message.' : null,
      written.droppedSuggestions.length > 0 ? 'The user dismissed the suggestions in droppedFromSuggestions before, so they were left out. Do not offer them again.' : null,
    ].filter(Boolean);
    const saved: SavedDigest = {
      sessionId: session.id,
      saved: true,
      questions: written.digest.questions.map(({ id }) => id),
      tracks: written.digest.tracks.map(({ id }) => id),
      news: written.digest.news.length,
    };
    if (written.answeredRemoved.length > 0) saved.answeredRemoved = written.answeredRemoved;
    if (written.droppedSuggestions.length > 0) saved.droppedFromSuggestions = written.droppedSuggestions;
    if (notes.length > 0) saved.note = notes.join(' ');
    return saved;
  };

  const handover = async (input: LeadActionInput, contextSessionId: string | null) => {
    if (contextSessionId) throw createError('Only the user hands a session to a lead', 403);
    const parsed = handoverInputSchema.safeParse(input);
    if (!parsed.success) throw createError('sessionId and leadId are required', 400);
    return handOver(parsed.data.sessionId, parsed.data.leadId);
  };

  const answer = async (input: LeadActionInput, contextSessionId: string | null) => {
    if (contextSessionId) throw createError("Only the user answers a lead's questions", 403);
    const parsed = answerInputSchema.safeParse(input);
    if (!parsed.success) throw createError('sessionId is required; add and remove are lists of <id>@<at>', 400);
    const session = await requireLead(parsed.data.sessionId);
    const { messageId, reply, confirm, remove } = parsed.data;
    if (messageId && (confirm || (remove && (journal.confirmed(session.id, messageId) || await answerAdmitted(session.id, session.directory, messageId))))) {
      journal.confirm(session.id, messageId);
      return { sessionId: session.id, confirmed: journal.confirmed(session.id, messageId) };
    }
    if ((reply || confirm) && !messageId) throw createError('A reply needs its messageId', 400);
    const outcome: AnswerWriteOutcome = { answered: null };
    const change = () => updateMetadata(session.id, (current) => {
      const stored = readLead(current);
      if (!stored) return null;
      if (messageId && remove && journal.confirmed(session.id, messageId)) return null;
      const pending = messageId && remove ? journal.pendingDecisions(session.id, messageId) : null;
      const removing = messageId && remove
        ? remove.filter((key) => pending?.some((decision) => decision.questionRevision === key))
        : remove ?? [];
      if (messageId && reply) journal.stage(session.id, stored, messageId, reply, now());
      const answered = answeredAfter(stored, reply?.answers.map(answeredKey) ?? parsed.data.add ?? [], removing);
      outcome.answered = answered;
      const unchanged = answered.length === (stored.answered ?? []).length && answered.every((key, index) => stored.answered?.[index] === key);
      return unchanged ? null : { openchamber: { lead: { answered } } };
    }, session.directory);
    try {
      await change();
    } catch (cause) {
      if (messageId && reply) journal.discard(session.id, messageId);
      throw cause;
    }
    if (messageId && remove) {
      if (journal.confirmed(session.id, messageId)) return { sessionId: session.id, confirmed: true };
      journal.discard(session.id, messageId);
    }
    if (!outcome.answered) throw createError('The user turned this session back into an ordinary one just now. Nothing was saved.', 409);
    return { sessionId: session.id, answered: outcome.answered };
  };

  const avatar = async (input: LeadActionInput, contextSessionId: string | null) => {
    if (contextSessionId) throw createError("Only the user picks a lead's face", 403);
    const parsed = avatarInputSchema.safeParse(input);
    if (!parsed.success) throw createError(`sessionId, at, icon and color (one of ${LEAD_COLOR_KEYS.join(', ')}, a #rrggbb color or null) are required`, 400);
    const { sessionId: id, at, icon, color } = parsed.data;
    const reference = parseGuestIconRef(icon);
    if (!reference && !LEAD_BOT_KEYS.some((key) => key === icon)) {
      throw createError('Choose a built-in icon or an icon from an extension pack.', 400);
    }
    const session = await requireLead(id);
    if (reference) {
      const available = await hasAvailableIcon(reference.extensionId, reference.packId, reference.iconId).catch(() => {
        throw createError('The extension icon catalog is unavailable. Nothing was saved.', 503);
      });
      if (!available) throw createError('This extension icon is unavailable for leads. Nothing was saved.', 400);
    }
    const outcome = { written: false };
    await updateMetadata(session.id, (current) => {
      if (readLead(current)?.at !== at) return null;
      outcome.written = true;
      return { openchamber: { lead: { avatar: { icon, color: color ?? LEAD_NO_COLOR } } } };
    }, session.directory);
    if (!outcome.written) throw createError('This session stopped being that lead just now. Nothing was saved.', 409);
    return { sessionId: session.id, avatar: { icon, color } };
  };

  const execute = async (action: string, input: LeadActionInput, contextSessionId: string | null, anchor?: string) => {
    if (action === 'lead.publish') {
      if (!anchor || !contextSessionId || input.sessionId !== undefined) throw createError('Call lead.publish without a target from the lead itself', 403);
      const session = await requireLead(contextSessionId);
      const lead = readLead(session.metadata);
      if (!lead) throw createError('This session is no longer a lead', 409);
      journal.stagePublication(session.id, anchor, lead.at);
      return { pending: true, instruction: 'Write the final answer now, without further tools.' };
    }
    if (action === 'lead.board') {
      if (!contextSessionId) throw createError('lead.board shows the work of the session that calls it, so it needs a calling session', 400);
      return board.execute(contextSessionId, input);
    }
    if (action === 'lead.boardView' || action === 'lead.setCap') {
      if (contextSessionId) throw createError('Only the user reads this board and sets the daily cap', 403);
      const session = await requireLead(z.string().safeParse(input.sessionId).data ?? null);
      return action === 'lead.setCap' ? setCap(session.id, input.cap) : userBoard(session.id, { sessionId: session.id, lists: input.lists });
    }
    if (action === 'lead.landing') {
      if (!contextSessionId) throw createError('lead.landing needs a calling session', 400);
      return landing(contextSessionId, input);
    }
    if (action === 'lead.budget') {
      if (!contextSessionId) throw createError('lead.budget needs a calling session', 400);
      return budget(contextSessionId, input);
    }
    if (action === 'lead.team') {
      const session = await requireLead(contextSessionId);
      return readTeam(session.id, readLead(session.metadata)?.digest);
    }
    if (action === 'lead.poolDetails') {
      if (contextSessionId) throw createError('Only the user reads squad details by session', 403);
      const request = z.object({
        sessionId: z.string().min(1), poolId: z.string().min(1), key: z.string().min(1).optional(),
        selectedKey: z.string().min(1).optional(), artifactId: z.uuid().optional(), messages: z.boolean().optional(),
      }).refine(({ key, selectedKey, artifactId, messages }) =>
        (!artifactId || (key && !selectedKey)) && (!messages || (!key && !selectedKey))).safeParse(input);
      if (!request.success) throw createError('Expected a lead and a squad', 400);
      const session = await requireLead(request.data.sessionId);
      const { poolId, key, selectedKey, artifactId, messages } = request.data;
      return readPool(session.id, poolId, key, selectedKey, artifactId, messages);
    }
    if (action === 'lead.readBrief') {
      if (contextSessionId) throw createError('Only the user reads a brief by session', 403);
      const session = await requireLead(z.string().safeParse(input.sessionId).data ?? null);
      const stored = await briefs.read(session.id);
      return { sessionId: session.id, brief: stored === null ? null : briefForDisplay(stored) };
    }
    if (action === 'lead.strategy') {
      if (contextSessionId) throw createError('Only the user controls strategic review', 403);
      const setting = z.object({ sessionId: z.string(), enabled: z.boolean(), locale: overviewLocaleSchema }).safeParse(input);
      if (!setting.success) throw createError('A sessionId and enabled boolean are required; locale must be a string', 400);
      const session = await requireLead(setting.data.sessionId);
      return strategy(session.id, session.directory, setting.data.enabled, readLead(session.metadata)?.digest, input.compact === true, setting.data.locale);
    }
    if (action === 'lead.refreshOverview') {
      if (contextSessionId) throw createError('Only the user refreshes the overview', 403);
      const request = z.object({ sessionId: z.string(), locale: overviewLocaleSchema }).safeParse(input);
      if (!request.success) throw createError('sessionId is required and locale must be a string', 400);
      const session = await requireLead(request.data.sessionId);
      return refreshOverview(session.id, session.directory, readLead(session.metadata)?.digest, input.compact === true, request.data.locale);
    }
    if (action === 'lead.overview' || action === 'lead.decisions') {
      if (action === 'lead.overview' && contextSessionId) throw createError('Only the user reads the overview', 403);
      const id = action === 'lead.overview' ? z.string().safeParse(input.sessionId).data ?? null : contextSessionId;
      const session = await requireLead(id);
      const page = pageInput.safeParse(input);
      if (!page.success) throw createError('before must be a positive sequence number', 400);
      if (action === 'lead.overview') {
        const mode = z.object({ compact: z.boolean().optional(), directionId: z.string().min(1).optional(), locale: overviewLocaleSchema }).safeParse(input);
        if (!mode.success) throw createError('Invalid Overview selection', 400);
        if (mode.data.compact && page.data.before) return journal.page(session.id, page.data.before);
        return overview(session.id, readLead(session.metadata)?.digest, page.data.before, mode.data.compact, mode.data.directionId, mode.data.locale);
      }
      const error = leadFieldError(action, input);
      if (error) throw createError(error, 400);
      if (decisionInput.keyof().options.every((key) => input[key] === undefined)) return journal.page(session.id, page.data.before);
      const parsed = decisionInput.safeParse(input);
      if (!parsed.success || page.data.before) throw createError('Send topic, decision and reason, or before alone to read a page.', 400);
      if (parsed.data.directionId && !directions.read(session.id, readLead(session.metadata)?.digest).has(parsed.data.directionId)) {
        throw createError('Use a track id from this lead', 409);
      }
      const decision = journal.add(session.id, parsed.data, now());
      changedOverview?.(session.id);
      return decision;
    }
    if (action === 'lead.handover') return handover(input, contextSessionId);
    if (action === 'lead.answer') return answer(input, contextSessionId);
    if (action === 'lead.avatar') return avatar(input, contextSessionId);
    if (action === 'lead.brief' || action === 'lead.digest') {
      const error = leadFieldError(action, input);
      if (error) throw createError(error, 400);
      return action === 'lead.brief' ? brief(contextSessionId, input) : digest(contextSessionId, input, anchor);
    }
    throw createError(`Unsupported lead action: ${action}`, 400);
  };

  const checkDirection = async (owner: string, id: string) => {
    const session = await requireLead(owner);
    if (directions.read(owner, readLead(session.metadata)?.digest).get(id)?.closedAt !== null) {
      const open = readLead(session.metadata)?.digest?.tracks.map((track) => track.id).join(', ') || 'none';
      throw createError(`directionId "${id}" is not an open track. Open tracks: ${open}. Use one of them, leave directionId out, or open it first with lead.digest tracks:[{id:"${id}",title:"...",line:"..."}].`, 409);
    }
  };
  const assign = (owner: string, id: string, member: string, direction: string | null, sent: number) => {
    journal.database().run('INSERT OR IGNORE INTO lead_assignments(owner,id,member,direction,sent) VALUES(?,?,?,?,?)',
      [owner, id, member, direction, sent]);
    directions?.assigned(owner, member, id);
    changedOverview(owner);
  };
  return { execute, checkDirection, assign };
};

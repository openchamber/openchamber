import { z } from 'zod';
import { parseGuestIconRef } from '@openchamber/sdk';
import { briefFill } from './brief-document.js';
import { readReview } from './read-review.js';
import { answeredAfter, applyDigestChanges, DIGEST_SECTIONS, digestForLead, digestPatch, LEAD_BOT_KEYS, LEAD_COLOR_KEYS, LEAD_HEX_COLOR, LEAD_NO_COLOR, openDigest, parseDigestInput, readLead, sectionInputSchema } from './metadata.js';
import type { AppliedDigest } from './metadata.js';
import type { createDirections } from './directions.js';
import type { MetadataDecider, SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { LeadBriefStore } from './brief-store.js';
import { decisionInput, pageInput, replySchema, type LeadJournal } from './journal.js';
import { answeredKey } from './metadata.js';
import { cardAnchor } from './publication.js';
import type { createChatReplies } from './chat-replies.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { createLeadOverview, OverviewLocale } from './overview.js';
import type { createStrategy } from './strategy.js';
import type { createTeamStatus } from './team-status.js';
import type { UserBoard } from '../work-board/user-board.js';
import type { WorkBoard } from '../work-board/board.js';
import { changeWake, type Wakes } from '../work-board/wakes.js';
import type { createPoolStore } from '../pools/store.js';

type Projection = ReturnType<ReturnType<typeof createLeadOverview>['overview']> & {
  strategy: ReturnType<ReturnType<typeof createStrategy>['state']>;
} | { direction: unknown };

interface LeadSession {
  id: string;
  parentID?: string | null | undefined;
  metadata: SessionMetadata | null | undefined;
  directory: string;
}

export interface LeadActionDependencies {
  publish: ReturnType<typeof createChatReplies>['publish'];
  board: WorkBoard;
  userBoard: UserBoard;
  readPool: ReturnType<typeof createPoolStore>['details'];
  readTeam: ReturnType<typeof createTeamStatus>;
  journal: LeadJournal;
  directions: ReturnType<typeof createDirections>;
  changedOverview: (owner: string) => void;
  answerAdmitted: (sessionId: string, directory: string, messageId: string) => Promise<boolean>;
  overview: (sessionId: string, metadata: LeadSession['metadata'], before?: number, compact?: boolean, directionId?: string, locale?: OverviewLocale) => Projection | Promise<Projection>;
  refreshOverview: (sessionId: string, directory: string, metadata: LeadSession['metadata'], compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
  strategy: (sessionId: string, directory: string, enabled: boolean, metadata: LeadSession['metadata'], compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
  getSession: (sessionId: string) => Promise<LeadSession | null>;
  updateMetadata: (sessionId: string, decide: MetadataDecider, directory: string) => Promise<{ changed: boolean }>;
  hasAvailableIcon: (extensionId: string, packId: string, iconId: string) => Promise<boolean>;
  briefs: Pick<LeadBriefStore, 'pathOf' | 'read' | 'readRaw'>;
  handOver: (sessionId: string, leadId: string) => Promise<{ sessionId: string; leadId: string }>;
  createError: (message: string, status: number) => Error;
  now?: () => number;
}

type LeadActionInput = Pick<ControlInput, 'text' | 'lists' | 'item' | 'judged' | 'compact' | 'locale' | 'poolId' | 'key' | 'selectedKey' | 'tracks' | 'questions' | 'news' | 'suggestions' | 'sessionId' | 'leadId' | 'add' | 'remove' | 'at' | 'icon' | 'color' | 'topic' | 'decision' | 'reason' | 'supersedes' | 'directionId' | 'before' | 'messageId' | 'reply' | 'confirm'>;

type DigestWriteOutcome = { applied: AppliedDigest | { error: string } | null };
type AnswerWriteOutcome = { answered: string[] | null };

type SavedDigest = {
  sessionId: string;
  saved: true;
  questions: string[];
  answeredRemoved?: string[];
  droppedFromSuggestions?: string[];
  note?: string;
};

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
const digestInputSchema = z.object({ questions: sectionInputSchema, tracks: sectionInputSchema, suggestions: sectionInputSchema });
const overviewLocaleSchema = z.string().max(64).optional();

const DIGEST_FIELD_HINTS = new Map(Object.entries({
  news: 'Overview summarizes changes automatically. Send news to Chat with lead.publish.',
  tracks: 'Work status lives on lead.board.',
  needsYou: 'What needs the user goes in questions, a card each: { id, title, about, question, options, recommended }.',
  now: 'Overview summarizes changes automatically.',
  strands: 'Work status lives on lead.board.',
}));
const CALL_FIELDS = ['action', 'sessionId', 'directory', 'projectId'];
const placeholderSchema = z.union([z.undefined(), z.null(), z.literal(false), z.literal(''), z.array(z.unknown()).length(0), z.strictObject({})]);

export const leadFieldError = (action: string, input: LeadActionInput, internal = false) => {
  if (action !== 'lead.brief' && action !== 'lead.digest' && action !== 'lead.decisions') return null;
  const fields = action === 'lead.decisions' ? [...decisionInput.keyof().options, 'before'] : action === 'lead.brief' ? [] : DIGEST_SECTIONS;
  const unknown = Object.entries(input)
    .filter(([name, value]) => {
      if (action === 'lead.digest' && name === 'tracks') return !internal && !placeholderSchema.safeParse(value).success;
      if (internal && action === 'lead.digest' && name === 'news') return false;
      if (action === 'lead.digest' && name === 'strands') return value !== undefined;
      return !fields.some((field) => field === name) && !CALL_FIELDS.includes(name) && !placeholderSchema.safeParse(value).success;
    })
    .map(([name]) => name);
  if (unknown.length === 0) return null;
  if (action === 'lead.brief') return `lead.brief takes no parameters (${unknown.join(', ')}). Edit the Markdown file directly. Nothing was saved.`;
  const moved = action === 'lead.digest' && unknown.some((name) => DIGEST_FIELD_HINTS.has(name))
    ? ` ${unknown.flatMap((name) => DIGEST_FIELD_HINTS.get(name) ?? []).join(' ')}`
    : internal ? '' : action === 'lead.decisions' ? ' Record a decision with topic, decision and reason.' : ' Use questions for the user or lead.publish for Chat.';
  return `${action} has no ${unknown.join(', ')}; it takes ${fields.filter((name) => name !== 'tracks').join(', ')}.${moved} Nothing was saved.`;
};

export const createLeadActions = ({ publish, board, userBoard, getSession, updateMetadata, hasAvailableIcon, briefs, handOver, createError, journal, answerAdmitted, overview, readPool, readTeam, refreshOverview, strategy, directions, changedOverview, now = Date.now }: LeadActionDependencies) => {
  const requireLead = async (sessionId: string | null) => {
    if (!sessionId) throw createError('Call this from the lead session itself', 400);
    const session = await getSession(sessionId);
    if (!session) throw createError(`Session not found: ${sessionId}`, 404);
    if (!readLead(session.metadata, session.parentID)) {
      throw createError('This session is not a lead. Only the user makes an existing session a lead, from its menu.', 409);
    }
    return session;
  };

  const brief = async (sessionId: string | null) => {
    const session = await requireLead(sessionId);
    const file = await briefs.readRaw(session.id) ?? '';
    return { sessionId: session.id, file: briefs.pathOf(session.id), empty: !file.trim(), ...briefFill(file) };
  };

  const digest = async (sessionId: string | null, input: LeadActionInput, messageId?: string) => {
    const fields = digestInputSchema.safeParse(input);
    if (!fields.success) throw createError('questions and suggestions are lists. Nothing was saved.', 400);
    const session = await requireLead(sessionId);
    const lead = readLead(session.metadata, session.parentID);
    const retired = input.news == null ? null : 'News was ignored. Overview summarizes changes automatically. Send news to Chat with lead.publish.';
    if (DIGEST_SECTIONS.every((name) => fields.data[name] === undefined || fields.data[name] === null)) {
      if (retired) return { sessionId: session.id, note: retired };
      const open = lead ? openDigest(lead) : undefined;
      const reports = journal?.database().all(`SELECT id AS reportId,json_extract(body,'$.sessionId') AS sessionId,
        json_extract(body,'$.machineId') AS machineId,json_extract(body,'$.assignment.id') AS assignmentId,
        json_extract(body,'$.at') AS at FROM lead_facts WHERE owner=? AND json_extract(body,'$.source')='session'
        ORDER BY sequence DESC LIMIT 40`, [session.id]);
      const result = { sessionId: session.id, empty: !open, digest: open ? digestForLead(open) : null };
      return reports?.length ? { ...result, reports } : result;
    }
    if (!(await briefs.read(session.id))?.trim()) {
      throw createError('This lead has no brief yet. Write the Markdown file at the path returned by lead.brief first, then send the digest again. Nothing was saved.', 409);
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
    if (parsed.changes.tracks.length || parsed.changes.questions.length) changedOverview?.(session.id);
    if (messageId && lead) {
      const known = new Set(previous?.questions.map(answeredKey));
      for (const key of written.digest.questions.map(answeredKey)) {
        if (!known.has(key)) journal.stagePublication(session.id, cardAnchor(messageId, key), lead.at);
      }
    }
    const notes = [
      retired,
      written.answeredRemoved.length > 0 ? 'The user answered the questions in answeredRemoved, so they left the queue; their answers reached you in a message.' : null,
      written.droppedSuggestions.length > 0 ? 'The user dismissed the suggestions in droppedFromSuggestions before, so they were left out. Do not offer them again.' : null,
    ].filter(Boolean);
    const saved: SavedDigest = {
      sessionId: session.id,
      saved: true,
      questions: written.digest.questions.map(({ id }) => id),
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
      changedOverview?.(session.id);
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
      if ((await change()).changed) changedOverview?.(session.id);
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

  const inCallOrder = createKeyedSerializer();
  const execute = async (action: string, input: LeadActionInput & Pick<ControlInput, 'wakeOnDone'>, contextSessionId: string | null, anchor?: string, wakes?: Wakes) => {
    if (action === 'lead.wake') {
      const session = await requireLead(contextSessionId);
      if (!wakes) throw createError('Team alarms are unavailable.', 503);
      return changeWake(session.id, input, board, wakes);
    }
    if (action === 'lead.publish') {
      if (!anchor || !contextSessionId || input.sessionId !== undefined) throw createError('Call lead.publish without a target from the lead itself', 403);
      return inCallOrder(contextSessionId, async () => {
        const session = await requireLead(contextSessionId);
        const lead = readLead(session.metadata, session.parentID);
        if (!lead) throw createError('This session is no longer a lead', 409);
        const text = z.string().optional().safeParse(input.text);
        if (!text.success) throw createError('Pass the Markdown answer as a string in text.', 400);
        return publish(session.id, session.directory, lead.at, anchor, text.data);
      });
    }
    if (action === 'lead.board') {
      if (!contextSessionId) throw createError('lead.board shows the work of the session that calls it, so it needs a calling session', 400);
      return board.execute(contextSessionId, input, wakes);
    }
    if (action === 'lead.boardView') {
      if (contextSessionId) throw createError('Only the user reads this board', 403);
      const session = await requireLead(z.string().safeParse(input.sessionId).data ?? null);
      return userBoard(session.id, { sessionId: session.id, lists: input.lists });
    }
    if (action === 'lead.team') {
      const session = await requireLead(contextSessionId);
      return readTeam(session.id, readLead(session.metadata, session.parentID)?.digest);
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
    if (action === 'lead.readReview') {
      if (contextSessionId) throw createError('Only the user reads strategic reviews', 403);
      const session = await requireLead(z.string().safeParse(input.sessionId).data ?? null);
      return { sessionId: session.id, review: readReview(journal, session.id) };
    }
    if (action === 'lead.readBrief') {
      if (contextSessionId) throw createError('Only the user reads a brief by session', 403);
      const session = await requireLead(z.string().safeParse(input.sessionId).data ?? null);
      const stored = await briefs.read(session.id);
      return { sessionId: session.id, brief: stored };
    }
    if (action === 'lead.strategy') {
      if (contextSessionId) throw createError('Only the user controls strategic review', 403);
      const setting = z.object({ sessionId: z.string(), enabled: z.boolean(), locale: overviewLocaleSchema }).safeParse(input);
      if (!setting.success) throw createError('A sessionId and enabled boolean are required; locale must be a string', 400);
      const session = await requireLead(setting.data.sessionId);
      return strategy(session.id, session.directory, setting.data.enabled, session.metadata, input.compact === true, setting.data.locale);
    }
    if (action === 'lead.refreshOverview') {
      if (contextSessionId) throw createError('Only the user refreshes the overview', 403);
      const request = z.object({ sessionId: z.string(), locale: overviewLocaleSchema }).safeParse(input);
      if (!request.success) throw createError('sessionId is required and locale must be a string', 400);
      const session = await requireLead(request.data.sessionId);
      return refreshOverview(session.id, session.directory, session.metadata, input.compact === true, request.data.locale);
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
        return overview(session.id, session.metadata, page.data.before, mode.data.compact, mode.data.directionId, mode.data.locale);
      }
      const error = leadFieldError(action, input);
      if (error) throw createError(error, 400);
      if (decisionInput.keyof().options.every((key) => input[key] === undefined)) return journal.page(session.id, page.data.before);
      const parsed = decisionInput.safeParse(input);
      if (!parsed.success || page.data.before) throw createError('Send topic, decision and reason, or before alone to read a page.', 400);
      if (parsed.data.directionId && !directions.read(session.id, readLead(session.metadata, session.parentID)?.digest).has(parsed.data.directionId)) {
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
      const error = leadFieldError(action, input, true);
      if (error) throw createError(error, 400);
      return action === 'lead.brief' ? brief(contextSessionId) : digest(contextSessionId, input, anchor);
    }
    throw createError(`Unsupported lead action: ${action}`, 400);
  };

  const assign = (owner: string, id: string, member: string, direction: string | null, sent: number) => {
    journal.database().run('INSERT OR IGNORE INTO lead_assignments(owner,id,member,direction,sent) VALUES(?,?,?,?,?)',
      [owner, id, member, direction, sent]);
    directions?.assigned(owner, member, id);
    changedOverview(owner);
  };
  return { execute, assign };
};

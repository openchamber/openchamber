import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectLocalImage } from '../markdown-image-grants/inspect-image.js';
import { asNonEmptyString, isString } from '../shared/guards.js';
import { isOperatorChildSession } from '../session-lineage.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { LocalImageInspection } from '../markdown-image-grants/inspect-image.js';
import type { ControlInput, ActionContext } from './contracts.js';
import type { createLaterPages } from './later-pages.js';
import type { createSharePagesRuntime } from '../share-pages/runtime.js';
import { renderShareResult } from '../share-pages/tool-result.js';

export type PageImageInspection = { source: string } & (LocalImageInspection | { status: 'too-heavy'; size: number });
export interface PageAnswerInput {
  sessionId?: unknown;
  callId?: unknown;
  notDrawn?: unknown;
  drawn?: unknown;
  declined?: unknown;
  summary?: unknown;
  data?: unknown;
}
export interface ReadPageAnswerResult {
  sessionId: string;
  callId: string;
  answer: PageAnswer;
}
export interface AgentPromptInput {
  metadata?: unknown;
}
export type PageAnswer =
  | { answered: true; summary: string; data: unknown; reason?: never; errors?: never }
  | { answered: false; reason: 'declined'; summary?: never; data?: never; errors?: never }
  | { answered: false; reason: 'ui-not-drawn'; errors: string[]; summary?: never; data?: never };
export type PageWaitChange =
  | { type: 'waiting'; sessionId: string; callId: string; title: string; directory: string | null }
  | { type: 'settled'; sessionId: string; callId: string };
export interface PageWaitOptions extends ActionContext {
  sessionId: string;
  callId: string;
  title: string;
}
export interface PageAnswersOptions {
  onWaitChange?: ((change: PageWaitChange) => void) | undefined;
}
export interface RenderPageContext extends ActionContext {
  sessionId?: string | null;
  callId?: string | null;
  onAccepted?: (() => void) | undefined;
}
export interface RenderPageDependencies {
  isEnabled: () => Promise<boolean>;
  pageAnswers: ReturnType<typeof createPageAnswers>;
  hasUnreadChat: (sessionId: string) => Promise<boolean>;
  readSession?: (sessionId: string) => Promise<Parameters<typeof isOperatorChildSession>[0]>;
  laterPages?: ReturnType<typeof createLaterPages> | null;
  sharePages?: ReturnType<typeof createSharePagesRuntime> | null;
}
const isText = (value: unknown): value is string => isString(value);

export const RENDER_PAGE_MAX_HTML_LENGTH = 200_000;
export const RENDER_PAGE_MAX_TITLE_LENGTH = 120;
const RENDER_PAGE_MAX_SUMMARY_LENGTH = 500;
const RENDER_PAGE_MAX_ANSWER_DATA_LENGTH = 16_000;
const RENDER_PAGE_DRAW_ACK_TIMEOUT_MS = 3_000;
type DrawAck = { result: 'drawn' } | { result: 'not-drawn'; errors: string[] } | { result: 'unconfirmed' };

const LOCAL_IMAGE_RE = /(["'`])((?:file:\/\/|\/(?!\/)|[A-Za-z]:[\\/])(?:(?!\1)[^<>\n])*?\.(?:png|jpe?g|gif|webp))\1|url\(\s*((?:file:\/\/|\/(?!\/)|[A-Za-z]:[\\/])[^"'`<>()\s]*?\.(?:png|jpe?g|gif|webp))\s*\)/gi;
export const RENDER_PAGE_IMAGE_BUDGET_BYTES = 25 * 1024 * 1024;

export const renderPageImageSources = (html: string) => {
  const sources = new Set<string>();
  for (const match of html.matchAll(LOCAL_IMAGE_RE)) sources.add(match[2] ?? match[3] ?? '');
  return [...sources];
};

export const fitRenderPageImages = async (html: string, inspect: (source: string) => Promise<LocalImageInspection>) => {
  const images: PageImageInspection[] = [];
  let shownBytes = 0;
  let totalBytes = 0;
  let full = false;
  for (const source of renderPageImageSources(html)) {
    const inspected = await inspect(source);
    if (inspected.status !== 'ready') {
      images.push({ source, ...inspected });
      continue;
    }
    totalBytes += inspected.size;
    full = full || shownBytes + inspected.size > RENDER_PAGE_IMAGE_BUDGET_BYTES;
    if (full) {
      images.push({ source, status: 'too-heavy', size: inspected.size });
      continue;
    }
    shownBytes += inspected.size;
    images.push({ source, ...inspected });
  }
  return { images, totalBytes };
};

const NOT_SHOWN_REASONS = {
  'too-heavy': 'past the page budget',
  missing: 'file not found',
  error: 'not a readable PNG, JPEG, GIF or WebP of at most 10 MB',
};
const toMegabytes = (bytes: number) => Math.round(bytes / (1024 * 1024) * 10) / 10;

const INERT_HTML_RE = /<!--[\s\S]*?-->|<script\b[^>]*\btype\s*=\s*["']?[\w.+/-]*json\b[^>]*>[\s\S]*?<\/script\s*>|<(style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const MEDIA_TAG_RE = /<(\/?)(video|audio|source)\b(?:"[^"]*"|'[^']*'|[^"'<>])*>/gi;

const localVideoSources = (html: string) => {
  const sources = new Set<string>();
  let parent = '';
  for (const [tag, closing, element = ''] of html.replace(INERT_HTML_RE, ' ').matchAll(MEDIA_TAG_RE)) {
    const name = element.toLowerCase();
    if (name !== 'source') parent = closing ? '' : name;
    if (closing || parent !== 'video') continue;
    const match = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/i.exec(tag);
    const source = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim().split(/[?#]/, 1)[0];
    if (!source || !/\.(?:mp4|m4v|mov|webm)$/i.test(source)) continue;
    if (/^(?:\/\/|[a-z][\w+.-]*:)/i.test(source) && !/^(?:file:\/\/|[a-z]:[\\/])/i.test(source)) continue;
    sources.add(source);
  }
  return [...sources];
};

const describeHiddenImages = async (html: string, directory: string | null | undefined) => {
  const { images, totalBytes } = await fitRenderPageImages(html, (source) => (
    inspectLocalImage({ source, directory, fsPromises: fs, path }).catch((): LocalImageInspection => ({ status: 'error' }))
  ));
  const hidden = images.filter((image) => image.status !== 'ready');
  const videos = localVideoSources(html);
  if (!hidden.length && !videos.length) return null;
  const tooHeavy = hidden.some((image) => image.status === 'too-heavy');
  const videoNote = 'Local videos cannot load in a srcdoc page. Link them in Markdown.';
  const imageNote = tooHeavy
    ? 'Some local images on the page do not show; images.notShown says which. A page shows its images in page order while their files add up to at most budgetMB, and these weigh weightMB: split the page or use smaller images.'
    : 'Some local images on the page do not show; images.notShown says which and why.';
  return {
    images: {
      shown: images.length - hidden.length,
      notShown: [
        ...hidden.map((image) => ({ src: image.source, reason: NOT_SHOWN_REASONS[image.status] })),
        ...videos.map((src) => ({ src, reason: videoNote })),
      ],
      ...(tooHeavy && { weightMB: toMegabytes(totalBytes), budgetMB: toMegabytes(RENDER_PAGE_IMAGE_BUDGET_BYTES) }),
    },
    note: [hidden.length && imageNote, videos.length && videoNote].filter(Boolean).join(' '),
  };
};

const TITLE_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const elementText = (html: string, pattern: RegExp) => (pattern.exec(html)?.[1] ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, entity: keyof typeof TITLE_ENTITIES) => TITLE_ENTITIES[entity])
  .replace(/\s+/g, ' ')
  .trim();
const renderPageTitleFromHtml = (html: string) => (
  elementText(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i)
  || elementText(html, /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)
).slice(0, RENDER_PAGE_MAX_TITLE_LENGTH).trim();
const RENDER_PAGE_FALLBACK_TITLE = 'Page';

const RENDER_PAGE_MAX_QUESTION_LENGTH = 2_000;
const renderPageQuestion = (field: string, content: string) => {
  const text = field === 'ui'
    ? content.trim()
    : content
      .replace(/<(script|style|template|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, entity: keyof typeof TITLE_ENTITIES) => TITLE_ENTITIES[entity])
      .replace(/\s+/g, ' ')
      .trim();
  const question = text.slice(0, RENDER_PAGE_MAX_QUESTION_LENGTH);
  const questionCaptured: 'none' | 'truncated' | 'static-text' | undefined = !question ? 'none'
    : text.length > question.length ? 'truncated'
      : field === 'html' && /<script\b/i.test(content) ? 'static-text' : undefined;
  return { question, questionCaptured };
};

const SHOWN_NOTE = "Shown to the user in the chat above your reply. Don't announce, describe or restate the page; reply with only what it doesn't already say.";

const ANSWERED_NOTE = "The user answered on the page. summary is their choice in words, data is what the page sent. Continue the task from it; the chat already shows the summary under the page, so don't repeat it back.";

export const RENDER_PAGE_CLOSED_IN_CHAT_NOTE = "The user did not answer on the page and wrote in the chat instead; their message follows this result. Continue from that message and don't ask the same question on a page again unless they want it.";

export const RENDER_PAGE_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost while this call waited for the user, so the page is closed and no answer came back. Don't show it again on your own: say what is blocked and end your turn; the user can ask you to continue.";

const UI_NOT_DRAWN_NOTE = "The chat could not draw this ui, so the user saw its source instead of fields. Fix the program from the errors below and call again.";

const DRAW_UNCONFIRMED_NOTE = "Accepted, and the page stays in the chat, but no open chat confirmed that it could draw it: the user may not have this session open right now. Don't send the page again just for this, and don't assume the user has seen it.";

const PAGE_SCRIPT_FAILED_NOTE = "The page's script threw before the page showed anything to answer with, so the user saw an empty page. Fix the script from the errors below and call again.";

const DECLINED_NOTE = "The user declined to answer on the page. Don't choose for them and don't ask the same question again. Stop here: say in one short line that you left it, and wait for their next message.";

const CHAT_SENT_EARLIER_NOTE = "The page did not wait: the user had already written in the chat before it appeared, and that message follows this result. They wrote it without seeing the page, so it is not an answer to it. Continue from that message; show the page again only if it still fits.";

export const isAgentPrompt = (metadata: AgentPromptInput['metadata']) => {
  const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === '[object String]';
  const fields = (value: AgentPromptInput['metadata']): { openchamber?: unknown; promptedBy?: unknown; sessionID?: unknown; schedule?: unknown; id?: unknown } | undefined => value == null ? undefined : Object(value);
  const record = fields(metadata);
  return [fields(fields(record?.openchamber)?.promptedBy)?.sessionID, fields(record?.schedule)?.id].some((value) => isText(value) && value.trim() !== '');
};

const SHARED_REMOTE_IMAGES_NOTE = "The page names https images: they show here but not on the shared page, which loads only data: and the local images the chat inlines.";

const REMOTE_IMAGE_RE = /(?:src\s*=\s*["']?|url\(\s*["']?)https?:\/\//i;

const LATER_NOTE = "Shown to the user. Keep working or end your turn. Their answer comes as a message in this session. If the question settles first, use render.withdraw with pageId and a short reason.";

const pageKey = (sessionId: string, callId: string) => `${sessionId}\u0000${callId}`;

export const readPageAnswer = (input: PageAnswerInput = {}): ReadPageAnswerResult => {
  const sessionId = isText(input.sessionId) ? input.sessionId.trim() : '';
  const callId = isText(input.callId) ? input.callId.trim() : '';
  if (!sessionId || !callId) {
    throw new OpenChamberControlError('sessionId and callId are required', 400);
  }
  if (Array.isArray(input.notDrawn)) {
    const errors = input.notDrawn.filter(isText).map((error) => error.slice(0, 500)).slice(0, 20);
    return { sessionId, callId, answer: { answered: false, reason: 'ui-not-drawn', errors } };
  }
  if (input.declined === true) return { sessionId, callId, answer: { answered: false, reason: 'declined' } };
  const summary = isText(input.summary) ? input.summary.trim() : '';
  if (!summary) {
    throw new OpenChamberControlError('summary is required: what the user chose, in a few words', 400);
  }
  if (summary.length > RENDER_PAGE_MAX_SUMMARY_LENGTH) {
    throw new OpenChamberControlError(`summary is ${summary.length} characters; the limit is ${RENDER_PAGE_MAX_SUMMARY_LENGTH}`, 400);
  }
  const data = input.data === undefined ? null : input.data;
  const dataLength = JSON.stringify(data).length;
  if (dataLength > RENDER_PAGE_MAX_ANSWER_DATA_LENGTH) {
    throw new OpenChamberControlError(`data is ${dataLength} characters as JSON; the limit is ${RENDER_PAGE_MAX_ANSWER_DATA_LENGTH}`, 413);
  }
  return { sessionId, callId, answer: { answered: true, summary, data } };
};

export const createPageAnswers = ({ onWaitChange = () => {} }: PageAnswersOptions = {}) => {
  const waiting = new Map<string, (answer: PageAnswer) => void>();
  const ackWaiting = new Map<string, (ack: DrawAck) => void>();

  const announce = (change: PageWaitChange) => {
    try {
      onWaitChange(change);
    } catch (error) {
      console.warn('[render.page] wait listener failed:', controlErrorFields(error)?.message ?? error);
    }
  };

  const wait = ({ sessionId, callId, title, directory, signal }: PageWaitOptions) => new Promise<PageAnswer>((resolve, reject) => {
    const key = pageKey(sessionId, callId);
    if (waiting.has(key)) {
      reject(new OpenChamberControlError('This call already shows a page that waits for an answer', 409));
      return;
    }
    if (signal?.aborted) {
      reject(new OpenChamberControlError('The page stopped waiting before the user answered', 499));
      return;
    }
    const onAbort = () => {
      if (waiting.delete(key)) announce({ type: 'settled', sessionId, callId });
      reject(new OpenChamberControlError('The page stopped waiting before the user answered', 499));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    waiting.set(key, (answer) => {
      waiting.delete(key);
      signal?.removeEventListener('abort', onAbort);
      announce({ type: 'settled', sessionId, callId });
      resolve(answer);
    });
    announce({ type: 'waiting', sessionId, callId, title, directory: directory || null });
  });

  const waitForDrawAck = ({ sessionId, callId, signal, onAccepted }: { sessionId: string; callId: string; signal?: AbortSignal | undefined; onAccepted?: (() => void) | undefined }) => new Promise<DrawAck>((resolve) => {
    const key = pageKey(sessionId, callId);
    if (signal?.aborted || ackWaiting.has(key)) {
      resolve({ result: 'unconfirmed' });
      return;
    }
    const giveUp = () => settle({ result: 'unconfirmed' });
    const timer = setTimeout(giveUp, RENDER_PAGE_DRAW_ACK_TIMEOUT_MS);
    timer.unref();
    const settle = (ack: DrawAck) => {
      ackWaiting.delete(key);
      clearTimeout(timer);
      signal?.removeEventListener('abort', giveUp);
      resolve(ack);
    };
    ackWaiting.set(key, settle);
    signal?.addEventListener('abort', giveUp, { once: true });
    onAccepted?.();
  });

  const answer = (input: PageAnswerInput = {}) => {
    if (input.drawn === true) {
      const settleAck = ackWaiting.get(pageKey(asNonEmptyString(input.sessionId) ?? '', asNonEmptyString(input.callId) ?? ''));
      settleAck?.({ result: 'drawn' });
      return { drawn: settleAck !== undefined };
    }
    const { sessionId, callId, answer: given } = readPageAnswer(input);
    const key = pageKey(sessionId, callId);
    const resolve = waiting.get(key);
    if (!resolve) {
      const resolveAck = ackWaiting.get(key);
      if (resolveAck && given.reason === 'ui-not-drawn') {
        resolveAck({ result: 'not-drawn', errors: given.errors });
        return { answered: false };
      }
      throw new OpenChamberControlError('This page is no longer waiting for an answer', 404);
    }
    resolve(given);
    return { answered: given.answered };
  };

  const release = (sessionId: string) => {
    for (const key of waiting.keys()) {
      if (!key.startsWith(pageKey(sessionId, ''))) continue;
      waiting.delete(key);
      announce({ type: 'settled', sessionId, callId: key.slice(pageKey(sessionId, '').length) });
    }
    for (const key of ackWaiting.keys()) {
      if (!key.startsWith(pageKey(sessionId, ''))) continue;
      ackWaiting.get(key)?.({ result: 'unconfirmed' });
    }
  };

  const isWaiting = (sessionId: string, callId: string) => waiting.has(pageKey(sessionId, callId));

  return { wait, answer, release, waitForDrawAck, isWaiting };
};

const OPERATOR_CHILD_REFUSAL = 'The user does not interact with this session. Show the page without awaitAnswer or answerLater. Ask your parent agent in plain text in a needs-decision report and end your turn. With result delivery active, the report can wake the parent so it can reply with a follow-up message.';

const isOperatorChild = async (readSession: NonNullable<RenderPageDependencies['readSession']>, sessionId: string) => {
  try {
    return isOperatorChildSession(await readSession(sessionId));
  } catch {
    return false;
  }
};

export const createRenderPageAction = ({ isEnabled, pageAnswers, hasUnreadChat, readSession = async () => null, laterPages = null, sharePages = null }: RenderPageDependencies) => async (input: ControlInput, { sessionId, callId, directory, signal, onAccepted }: RenderPageContext = {}, action: 'render.page' | 'render.list' | 'render.withdraw' = 'render.page') => {
  if (!await isEnabled()) {
    throw new OpenChamberControlError('The render tool is turned off in OpenChamber settings', 403);
  }
  if (action !== 'render.page') {
    if (!sessionId) throw new OpenChamberControlError('This action needs a calling session', 400);
    if (!laterPages) throw new OpenChamberControlError('This server cannot keep pages open for a later answer', 503);
    if (action === 'render.list') return { pages: await laterPages.listOpen(sessionId) };
    const pageId = asNonEmptyString(input.pageId);
    if (!pageId) throw new OpenChamberControlError('pageId is required', 400);
    return await laterPages.withdraw({ sessionId, pageId, reason: input.reason });
  }
  if ((input.awaitAnswer === true || input.answerLater === true) && sessionId && await isOperatorChild(readSession, sessionId)) {
    throw new OpenChamberControlError(OPERATOR_CHILD_REFUSAL, 403);
  }
  const shareRequested = input.share !== undefined && input.share !== null;
  if (!shareRequested && input.recipients !== undefined) {
    if (sharePages?.isAvailable() !== true) throw new OpenChamberControlError('Sharing pages is not available in enterprise mode without a relay the policy allows. Nothing was shown or sent', 403, { code: 'enterprise_mode' });
    throw new OpenChamberControlError('recipients belongs inside share: { "share": { "recipients": [...] } }. Nothing was shown or sent', 400);
  }
  const sharing = shareRequested ? sharePages : null;
  if (shareRequested) {
    if (!sharing) throw new OpenChamberControlError('Sharing pages is not available on this server', 503);
    if (!sharing.isAvailable()) {
      throw new OpenChamberControlError('Sharing pages is not available in enterprise mode without a relay the policy allows.', 403, { code: 'enterprise_mode' });
    }
    if (input.awaitAnswer === true) {
      throw new OpenChamberControlError('share and awaitAnswer do not go together: a shared page is answered by other people, later, as messages. Drop awaitAnswer', 400);
    }
    if (input.answerLater === true) {
      throw new OpenChamberControlError('share and answerLater do not go together: a shared page is answered by other people, not in this chat. Drop answerLater', 400);
    }
  }
  const html = isText(input.html) ? input.html : '';
  const ui = isText(input.ui) ? input.ui : '';
  const share = sharing ? sharing.parseRequest(input.share) : null;
  if (sharing && share && (share.message !== null || share.plan !== null)) {
    if (html.trim() || ui.trim()) throw new OpenChamberControlError('share.message and share.plan replace ui and html: send one of them', 400);
    const title = (isText(input.title) ? input.title.trim() : '') || (share.plan ? 'Plan' : 'Message');
    if (title.length > RENDER_PAGE_MAX_TITLE_LENGTH) throw new OpenChamberControlError(`title is ${title.length} characters; the limit is ${RENDER_PAGE_MAX_TITLE_LENGTH}`, 400);
    return renderShareResult(title, await sharing.createGroup({ sessionId, callId, title, share }));
  }
  if (html.trim() && ui.trim()) {
    throw new OpenChamberControlError('Send html or ui, not both', 400);
  }
  if (!html.trim() && !ui.trim()) {
    throw new OpenChamberControlError('html or ui is required: one complete, self-contained HTML document, or one complete openui-lang program. Send it and title together in one call', 400);
  }
  const [field, content] = ui.trim() ? ['ui', ui] as const : ['html', html] as const;
  if (content.length > RENDER_PAGE_MAX_HTML_LENGTH) {
    throw new OpenChamberControlError(`${field} is ${content.length} characters; the limit is ${RENDER_PAGE_MAX_HTML_LENGTH}. Make the page smaller`, 400);
  }
  const title = (isText(input.title) ? input.title.trim() : '')
    || (html ? renderPageTitleFromHtml(html) : '')
    || RENDER_PAGE_FALLBACK_TITLE;
  if (title.length > RENDER_PAGE_MAX_TITLE_LENGTH) {
    throw new OpenChamberControlError(`title is ${title.length} characters; the limit is ${RENDER_PAGE_MAX_TITLE_LENGTH}`, 400);
  }
  const hidden = html ? await describeHiddenImages(html, directory) : null;
  const withHidden = <Result>(result: Result, note: string) => (hidden
    ? { ...result, note: `${note} ${hidden.note}`, images: hidden.images }
    : { ...result, note });
  if (sharing && share) {
    const { note, ...result } = renderShareResult(title, await sharing.createGroup({ sessionId, callId, title, share }));
    return withHidden(result, REMOTE_IMAGE_RE.test(html) ? `${note}\n${SHARED_REMOTE_IMAGES_NOTE}` : note);
  }
  if (input.answerLater === true) {
    if (input.awaitAnswer === true) {
      throw new OpenChamberControlError('Send awaitAnswer or answerLater, not both: awaitAnswer waits for the answer, answerLater returns at once and the answer comes later as a message', 400);
    }
    if (!sessionId || !callId) {
      throw new OpenChamberControlError('This connection cannot keep a page open for a later answer; ask in text', 400);
    }
    if (!laterPages) {
      throw new OpenChamberControlError('This server cannot keep a page open for a later answer; ask in text', 503);
    }
    await laterPages.open({ sessionId, callId, title, field, ...renderPageQuestion(field, content), directory });
    return withHidden({ shown: true, title, answerLater: true, pageId: callId }, LATER_NOTE);
  }
  if (input.awaitAnswer !== true) {
    if (field === 'ui') {
      const ack = sessionId && callId ? await pageAnswers.waitForDrawAck({ sessionId, callId, signal, onAccepted }) : { result: 'unconfirmed' as const };
      if (ack.result === 'not-drawn') {
        return { title, answer: { answered: false, reason: 'ui-not-drawn' }, note: [UI_NOT_DRAWN_NOTE, ...ack.errors].join('\n') };
      }
      if (ack.result === 'unconfirmed') return { drawn: 'unconfirmed', title, note: DRAW_UNCONFIRMED_NOTE };
    }
    return withHidden({ shown: true, title }, SHOWN_NOTE);
  }
  if (!sessionId || !callId) {
    throw new OpenChamberControlError('This connection cannot wait for an answer on a page; show the page without awaitAnswer and ask in text', 400);
  }
  if (await hasUnreadChat(sessionId)) {
    return withHidden({ title, answer: { answered: false, reason: 'chat-sent-earlier' } }, CHAT_SENT_EARLIER_NOTE);
  }
  const answer = await pageAnswers.wait({ sessionId, callId, title, directory, signal });
  if (answer.reason === 'ui-not-drawn') {
    const note = field === 'html' ? PAGE_SCRIPT_FAILED_NOTE : UI_NOT_DRAWN_NOTE;
    return { title, answer: { answered: false, reason: 'ui-not-drawn' }, note: [note, ...answer.errors].join('\n') };
  }
  if (answer.reason === 'declined') {
    return { title, answer, note: DECLINED_NOTE };
  }
  return withHidden({ title, answer }, ANSWERED_NOTE);
};

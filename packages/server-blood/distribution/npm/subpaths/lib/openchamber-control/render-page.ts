import fs from 'node:fs/promises';
import path from 'node:path';
import { binding } from '../../native.js';
import { inspectLocalImage, type LocalImageInspection } from '../markdown-image-grants/inspect-image.js';
import { isOperatorChildSession } from '../session-lineage.js';
import { renderShareResult } from '../share-pages/tool-result.js';
import { OpenChamberControlError } from './error.js';
import type { ControlInput } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/render-page.js';
export type * from '../../../contracts/lib/openchamber-control/render-page.js';
export { createPageAnswers, isAgentPrompt, readPageAnswer } from '../../control-cards.js';

export const RENDER_PAGE_MAX_HTML_LENGTH = 200000;
export const RENDER_PAGE_MAX_TITLE_LENGTH = 120;
export const RENDER_PAGE_IMAGE_BUDGET_BYTES = 25 * 1024 * 1024;
export const RENDER_PAGE_CLOSED_IN_CHAT_NOTE = "The user did not answer on the page and wrote in the chat instead; their message follows this result. Continue from that message and don't ask the same question on a page again unless they want it.";
export const RENDER_PAGE_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost while this call waited for the user, so the page is closed and no answer came back. Don't show it again on your own: say what is blocked and end your turn; the user can ask you to continue.";

type Failure = typeof OpenChamberControlError;
type Render = ReturnType<typeof API.createRenderPageAction>;
type Context = API.RenderPageContext;
type Result = Awaited<ReturnType<Render>>;
type Sharing = NonNullable<API.RenderPageDependencies['sharePages']>;
type Share = ReturnType<Sharing['parseRequest']>;
type Page = { title: string; field: 'html' | 'ui'; content: string; html: string };
type Hidden = { images: object; note: string } | null;
type Budget = { images: API.PageImageInspection[]; shownBytes: number; totalBytes: number; full: boolean };
const fit = binding<(budget: Budget, source: string, found: LocalImageInspection) => void>('control.pageFit');
const hiddenOf = binding<(html: string, images: API.PageImageInspection[], total: number) => Hidden>('control.pageHidden');
const questionOf = binding<(field: Page['field'], content: string) => { question: string; questionCaptured?: 'static-text' | 'truncated' | 'none' }>('control.pageQuestion');
const shares = binding<(error: Failure, input: ControlInput, sharing: Sharing | null) => boolean>('control.pageShare');
const read = binding<(error: Failure, input: ControlInput, share: Share | null) => Page | { title: string }>('control.pageInput');
const later = binding<(error: Failure, input: ControlInput, session: Context['sessionId'], call: Context['callId'],
  pages: API.RenderPageDependencies['laterPages']) => void>('control.pageLater');
const result = binding<(kind: string, title: string, hidden: Hidden,
  extra?: string[] | API.PageAnswer | ReturnType<typeof renderShareResult>, html?: string) => Result>('control.pageResult');
export const renderPageImageSources = binding<typeof API.renderPageImageSources>('control.pageSources');

export const fitRenderPageImages: typeof API.fitRenderPageImages = async (html, inspect) => {
  const budget: Budget = { images: [], shownBytes: 0, totalBytes: 0, full: false };
  for (const source of renderPageImageSources(html)) fit(budget, source, await inspect(source));
  return { images: budget.images, totalBytes: budget.totalBytes };
};
async function findHidden(html: string, directory: string | null | undefined) {
  if (!html) return null;
  const inspect = (source: string) => inspectLocalImage({ source, directory, fsPromises: fs, path })
    .catch((): LocalImageInspection => ({ status: 'error' }));
  const { images, totalBytes } = await fitRenderPageImages(html, inspect);
  return hiddenOf(html, images, totalBytes);
}

export const createRenderPageAction: typeof API.createRenderPageAction = ({
  isEnabled, pageAnswers, hasUnreadChat, readSession = async () => null, laterPages = null, sharePages = null,
}) => async (input, { sessionId, callId, directory, signal, onAccepted } = {}) => {
  if (!await isEnabled()) throw new OpenChamberControlError('The render tool is turned off in OpenChamber settings', 403);
  if ((input.awaitAnswer === true || input.answerLater === true) && sessionId) {
    const child = await Promise.resolve().then(() => readSession(sessionId)).then(isOperatorChildSession).catch(() => false);
    if (child) {
      throw new OpenChamberControlError('The user does not interact with this session. Show the page without awaitAnswer or answerLater. Ask your parent agent in plain text in a needs-decision report and end your turn. With result delivery active, the report can wake the parent so it can reply with a follow-up message.', 403);
    }
  }
  const sharing = shares(OpenChamberControlError, input, sharePages) ? sharePages : null;
  const share = sharing?.parseRequest(input.share) ?? null;
  const page = read(OpenChamberControlError, input, share);
  const { title } = page;
  const send = async (group: Sharing, request: Share) => renderShareResult(title, await group.createGroup({ sessionId, callId, title, share: request }));
  if (!('field' in page)) {
    if (sharing && share) return send(sharing, share);
    throw new TypeError('A page without content needs a share');
  }
  const { field, content, html } = page;
  const hidden = await findHidden(html, directory);
  if (sharing && share) return result('shared', title, hidden, await send(sharing, share), html);
  if (input.answerLater === true) {
    later(OpenChamberControlError, input, sessionId, callId, laterPages);
    if (laterPages && sessionId && callId) await laterPages.open({ sessionId, callId, title, field, ...questionOf(field, content), directory });
    return result('later', title, hidden);
  }
  if (input.awaitAnswer !== true) {
    if (field === 'html') return result('shown', title, hidden);
    const ack = sessionId && callId ? await pageAnswers.waitForDrawAck({ sessionId, callId, signal, onAccepted }) : { result: 'unconfirmed' as const };
    if (ack.result === 'not-drawn') return result('ui-failed', title, null, ack.errors);
    return ack.result === 'unconfirmed' ? result('unconfirmed', title, null) : result('shown', title, hidden);
  }
  if (!sessionId || !callId) {
    throw new OpenChamberControlError('This connection cannot wait for an answer on a page; show the page without awaitAnswer and ask in text', 400);
  }
  if (await hasUnreadChat(sessionId)) return result('earlier', title, hidden);
  const answer = await pageAnswers.wait({ sessionId, callId, title, directory, signal });
  if (answer.reason === 'ui-not-drawn') return result(`${field}-failed`, title, null, answer.errors);
  return answer.reason === 'declined' ? result('declined', title, null, answer) : result('answered', title, hidden, answer);
};

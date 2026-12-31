import { z } from 'zod';
import { binding } from '../../native.js';
import type * as Target from '../../../contracts/lib/notifications/session-target.js';

export const createTurnReplies = binding<typeof Target.createTurnReplies>('account.replies');
const panel = /^workflow:panel:([^:]+):/;
export const workflowRunOfQuestion: typeof Target.workflowRunOfQuestion = (sessionId, askId) =>
  !sessionId && askId ? panel.exec(askId)?.[1] : undefined;
export const buildSessionDeepLinkUrl: typeof Target.buildSessionDeepLinkUrl = (session, message) => {
  if (!session) return '/';
  return `/?session=${encodeURIComponent(session)}` + (message ? `&message=${encodeURIComponent(message)}` : '');
};
export const buildQuestionDeepLinkUrl: typeof Target.buildQuestionDeepLinkUrl = (session, question, directory) => {
  const run = workflowRunOfQuestion(undefined, question);
  const link = buildSessionDeepLinkUrl(session);
  if (!run) return link;
  if (session) return `${link}&workflowRun=${encodeURIComponent(run)}`;
  return directory ? `/?workflowRun=${encodeURIComponent(run)}&workflowDir=${encodeURIComponent(directory)}` : link;
};
const sideThread = z.object({ openchamber: z.object({ kind: z.literal('btw'), originalSessionID: z.string().min(1) }) });
export const resolveReplyTarget: typeof Target.resolveReplyTarget = async (info, read) => {
  const id = info?.id;
  if (!id || typeof id !== 'string') return undefined;
  const metadata = await read().catch(() => null);
  return metadata == null || sideThread.safeParse(metadata).success ? undefined : id;
};
export const createTargetMetadataReader: typeof Target.createTargetMetadataReader = (read, fetchRecord) =>
  async (id, directory, space) => {
    if (!space && read) return await read(id, { signal: AbortSignal.timeout(2000) }) ?? null;
    const record = await fetchRecord(id, directory, space);
    return record ? record.metadata ?? {} : null;
  };

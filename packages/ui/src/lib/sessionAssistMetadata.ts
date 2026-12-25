import type { Session } from '@/lib/opencode/model';

export interface SessionAssistPayload {
  recap: string;
  replies: string[];
  quote: string;
  asked: boolean;
  forMessageID: string;
  generatedAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function getSessionAssist(session: Session | null | undefined): SessionAssistPayload | null {
  const metadata = (session as { metadata?: unknown } | null | undefined)?.metadata;
  if (!isRecord(metadata)) return null;
  const namespace = metadata.openchamber;
  if (!isRecord(namespace)) return null;
  const assist = namespace.assist;
  if (!isRecord(assist)) return null;

  const recap = typeof assist.recap === 'string' ? assist.recap.trim() : '';
  const listed: unknown[] = Array.isArray(assist.replies) ? assist.replies : [assist.suggestion];
  const replies = listed.flatMap((reply) => (typeof reply === 'string' && reply.trim() ? [reply.trim()] : []));
  const quote = typeof assist.quote === 'string' ? assist.quote.trim() : '';
  const forMessageID = typeof assist.forMessageID === 'string' ? assist.forMessageID : '';
  if (!forMessageID || (!recap && !quote && replies.length === 0)) return null;

  return {
    recap,
    replies,
    quote,
    asked: assist.asked === true || quote !== '',
    forMessageID,
    generatedAt: typeof assist.generatedAt === 'number' ? assist.generatedAt : 0,
  };
}

export function getCurrentSessionAssist(session: Session | null | undefined): SessionAssistPayload | null {
  const assist = getSessionAssist(session);
  if (!assist || !session) return null;
  if (session.revert?.messageID) return null;
  const idleAt = session.time?.idle ?? 0;
  return assist.generatedAt >= idleAt ? assist : null;
}

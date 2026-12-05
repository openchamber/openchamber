
import { z } from 'zod';
import { hasProperties } from '../shared/object-guards.js';

const hiddenRecordSchema = z.object({ metadata: z.object({ hidden: z.literal(true) }) });

const wireSessionSchema = z.object({
  type: z.string().catch(''),
  data: z.object({
    sessionID: z.string().optional().catch(undefined),
    id: z.string().optional().catch(undefined),
    metadata: z.unknown().optional(),
    info: z.object({ id: z.string().optional().catch(undefined), metadata: z.unknown().optional() }).optional().catch(undefined),
  }),
});

const sessionPageSchema = z.object({ data: z.array(z.unknown()) }).passthrough();
const activeMapSchema = z.record(z.string(), z.unknown());
const activeAnswerSchema = z.object({ data: activeMapSchema }).passthrough();
const hasSessionFields = (value: unknown): value is { id?: unknown } => value != null;
const optionalSession = <Session>(value: Session) => hasSessionFields(value) ? value : undefined;

export const createHiddenSessionRegistry = () => {
  const explicit = new Set<unknown>();
  const learned = new Set<unknown>();

  const isHiddenRecord = <Record>(record: Record) => hasProperties(record) && hasProperties(record.metadata)
    && record.metadata.hidden === true && hiddenRecordSchema.safeParse(record).success;
  const isHidden = (sessionID: unknown) => explicit.has(sessionID) || learned.has(sessionID);
  const has = <SessionID, Record>(sessionID: SessionID, record?: Record) => {
    if (hasProperties(record) && hasProperties(record.metadata)) {
      setLearned(sessionID, isHiddenRecord(record));
    }
    return isHidden(sessionID) || isHiddenRecord(record);
  };
  const setLearned = <SessionID>(sessionID: SessionID, hidden: boolean) => {
    if (!sessionID) return;
    if (hidden) learned.add(sessionID);
    else learned.delete(sessionID);
  };
  const learn = <Session>(sessions: Session[]) => {
    for (const session of sessions) {
      const fields = optionalSession(session);
      if (!fields?.id || !hasProperties(session) || !hasProperties(session.metadata)) continue;
      setLearned(fields.id, isHiddenRecord(session));
    }
  };
  const visible = <Session>(sessions: Session[]) => {
    learn(sessions);
    return sessions.filter((session) => !isHidden(optionalSession(session)?.id));
  };
  const visibleActive = <Value>(map: Record<string, Value>) => Object.fromEntries(Object.entries(map).filter(([id]) => !isHidden(id)));

  return {
    add<SessionID>(sessionID: SessionID) {
      if (sessionID) explicit.add(sessionID);
    },
    setHidden<SessionID>(sessionID: SessionID, hidden: boolean) {
      setLearned(sessionID, hidden);
    },
    has,
    isHiddenPayload<Payload>(payload: Payload) {
      const parsed = wireSessionSchema.safeParse(payload);
      if (!parsed.success) return false;
      const { type, data } = parsed.data;
      const recordId = data.info?.id ?? data.sessionID ?? data.id;
      const metadata = data.metadata !== undefined ? data.metadata : data.info?.metadata;
      if (type.startsWith('session.') && recordId && metadata !== undefined) {
        setLearned(recordId, isHiddenRecord({ metadata }));
      }
      if (explicit.size === 0 && learned.size === 0) return false;
      return isHidden(data.sessionID) || isHidden(data.info?.id) || (type.startsWith('session.') && isHidden(data.id));
    },
    filterSessionList<Body>(body: Body) {
      if (Array.isArray(body)) return visible(body);
      const page = sessionPageSchema.safeParse(body);
      return page.success ? { ...page.data, data: visible(page.data.data) } : body;
    },
    filterActive<Body>(body: Body) {
      if (explicit.size === 0 && learned.size === 0) return body;
      const wrapped = activeAnswerSchema.safeParse(body);
      if (wrapped.success) return { ...wrapped.data, data: visibleActive(wrapped.data.data) };
      const bare = activeMapSchema.safeParse(body);
      return bare.success ? visibleActive(bare.data) : body;
    },
  };
};

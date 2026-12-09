import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { asNonEmptyString, isRecord } from '../../shared/object-guards.js';
import type { JsonValue } from '../../shared/json-values.js';
import type { TranslatedEvent } from '../../event-stream/translate-v2.js';

export const DAILY_CONVERSATION_LIMIT = 20;
const PENDING_RESERVATION_TTL_MS = 24 * 60 * 60 * 1000;
const TEXT_EVENT_TYPES = new Set(['session.text.delta', 'session.text.ended']);

export interface ConversationQuota {
  date: string;
  started: number;
}

export interface ConversationReservation {
  id: string;
  sessionID: string;
  reservedAt: number;
  hasText: boolean;
}

interface QuotaState {
  date: string;
  started: number;
  pending: ConversationReservation[];
}

export type ReserveConversationResult = {
  allowed: boolean;
  quota: ConversationQuota;
  limit: number;
  reservationId?: string | null;
};

const storedReservationSchema = z.object({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  reservedAt: z.number().finite(),
  hasText: z.boolean().optional(),
});

const storedQuotaSchema = z.object({
  date: z.string(),
  started: z.number().int().min(0),
  pending: z.array(storedReservationSchema).optional(),
}).loose();

const streamStatusSchema = z.object({ type: z.string().optional() }).loose();

const streamEventSchema = z.object({
  type: z.string().optional(),
  data: z.object({
    sessionID: z.string().optional(),
    delta: z.string().optional(),
    text: z.string().optional(),
    reason: z.string().optional(),
    status: streamStatusSchema.optional(),
  }).loose().optional(),
  properties: z.object({
    sessionID: z.string().optional(),
    status: streamStatusSchema.optional(),
  }).loose().optional(),
}).loose();

const translatedEventSchema = z.object({
  type: z.string(),
  properties: z.object({ sessionID: z.string().optional() }).loose().optional(),
}).loose();

interface ConversationQuotaOptions {
  filePath: string;
  limit?: number | undefined;
  now?: (() => number) | undefined;
  today?: ((now: number) => string) | undefined;
  onChanged?: ((quota: ConversationQuota, limit: number) => void) | undefined;
  logger?: Pick<Console, 'warn'> | undefined;
}

const localDate = (timestamp: number) => new Intl.DateTimeFormat('en-CA').format(new Date(timestamp));

const createReservationID = () => `lic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const createConversationQuota = ({
  filePath,
  limit = DAILY_CONVERSATION_LIMIT,
  now = Date.now,
  today = localDate,
  onChanged = () => {},
  logger = console,
}: ConversationQuotaOptions) => {
  let state: QuotaState | null = null;
  const settledKeys = new Map<string, string>();

  const persist = () => {
    if (!state) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const temp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(temp, filePath);
    } catch (error) {
      logger.warn('[license] failed to persist conversation quota:', isRecord(error) ? error.message : error);
    }
  };

  const readState = (date: string, timestamp: number): QuotaState => {
    const fresh: QuotaState = { date, started: 0, pending: [] };
    let stored: string;
    try {
      stored = fs.readFileSync(filePath, 'utf8');
    } catch {
      return fresh;
    }
    const parsed = (() => {
      try {
        return storedQuotaSchema.safeParse(JSON.parse(stored));
      } catch {
        return null;
      }
    })();
    if (!parsed || !parsed.success || parsed.data.date !== date) return fresh;
    const pending = (parsed.data.pending ?? [])
      .filter((entry) => timestamp - entry.reservedAt <= PENDING_RESERVATION_TTL_MS)
      .map((entry) => ({
        id: entry.id,
        sessionID: entry.sessionID,
        reservedAt: entry.reservedAt,
        hasText: entry.hasText === true,
      }));
    return { date, started: parsed.data.started, pending };
  };

  const getState = (): QuotaState => {
    const timestamp = now();
    const date = today(timestamp);
    if (!state) {
      state = readState(date, timestamp);
      return state;
    }
    if (state.date !== date) {
      state = { date, started: 0, pending: [] };
      settledKeys.clear();
    }
    return state;
  };

  const quotaOf = (current: QuotaState): ConversationQuota => ({ date: current.date, started: current.started });

  const notifyChanged = (current: QuotaState) => {
    try {
      onChanged(quotaOf(current), limit);
    } catch (error) {
      logger.warn('[license] quota change listener failed:', isRecord(error) ? error.message : error);
    }
  };

  const getQuota = (): ConversationQuota => quotaOf(getState());

  const pendingCount = () => getState().pending.length;

  const reserveConversation = (sessionID: string, idempotencyKey?: string | null): ReserveConversationResult => {
    const current = getState();
    const normalizedSessionID = asNonEmptyString(sessionID) ?? '';
    const key = asNonEmptyString(idempotencyKey);
    if (!normalizedSessionID) {
      return { allowed: false, quota: quotaOf(current), limit };
    }

    if (key) {
      const existing = current.pending.find((entry) => entry.sessionID === normalizedSessionID && entry.id === key);
      if (existing) {
        return { allowed: true, quota: quotaOf(current), limit, reservationId: existing.id };
      }
      if (settledKeys.get(key) === current.date) {
        return { allowed: true, quota: quotaOf(current), limit, reservationId: null };
      }
    }

    if (current.started + current.pending.length >= limit) {
      return { allowed: false, quota: quotaOf(current), limit };
    }

    const reservation: ConversationReservation = {
      id: key ?? createReservationID(),
      sessionID: normalizedSessionID,
      reservedAt: now(),
      hasText: false,
    };
    current.pending.push(reservation);
    persist();
    return { allowed: true, quota: quotaOf(current), limit, reservationId: reservation.id };
  };

  const cancelConversation = (reservationId: string): boolean => {
    const current = getState();
    const index = current.pending.findIndex((entry) => entry.id === reservationId);
    if (index === -1) return false;
    current.pending.splice(index, 1);
    persist();
    return true;
  };

  const markHasText = (reservation: ConversationReservation) => {
    if (reservation.hasText) return;
    reservation.hasText = true;
    persist();
  };

  const commit = (reservation: ConversationReservation): boolean => {
    const current = getState();
    const index = current.pending.findIndex((entry) => entry.id === reservation.id);
    if (index === -1) return false;
    current.pending.splice(index, 1);
    if (!reservation.hasText) {
      persist();
      return false;
    }
    current.started += 1;
    settledKeys.set(reservation.id, current.date);
    persist();
    notifyChanged(current);
    return true;
  };

  const firstPendingForSession = (sessionID: string): ConversationReservation | null => (
    getState().pending.find((entry) => entry.sessionID === sessionID) ?? null
  );

  const processStreamEvent = (payload: JsonValue, translated: readonly TranslatedEvent[] = []): boolean => {
    const parsedPayload = streamEventSchema.safeParse(payload);
    if (!parsedPayload.success) return false;
    const data = parsedPayload.data.data ?? {};
    const properties = parsedPayload.data.properties ?? {};
    const translatedParsed = z.array(translatedEventSchema).safeParse(translated);
    const translatedEvents = translatedParsed.success ? translatedParsed.data : [];
    const translatedProperties = translatedEvents
      .map((entry) => entry.properties)
      .find((entry) => entry !== undefined) ?? {};
    const sessionID = asNonEmptyString(data.sessionID)
      ?? asNonEmptyString(properties.sessionID)
      ?? asNonEmptyString(translatedProperties.sessionID);
    if (!sessionID) return false;

    const reservation = firstPendingForSession(sessionID);
    if (!reservation) return false;

    const type = asNonEmptyString(parsedPayload.data.type) ?? '';

    if (TEXT_EVENT_TYPES.has(type)) {
      const text = asNonEmptyString(data.delta) ?? asNonEmptyString(data.text);
      if (text) markHasText(reservation);
      return false;
    }

    if (type === 'session.execution.failed' || type === 'session.error') {
      cancelConversation(reservation.id);
      return false;
    }

    if (type === 'session.execution.interrupted') {
      if (asNonEmptyString(data.reason) === 'shutdown') return false;
      return commit(reservation);
    }

    if (type === 'session.execution.succeeded' || type === 'session.idle') {
      return commit(reservation);
    }

    if (type === 'session.status') {
      const status = data.status ?? properties.status ?? {};
      if (asNonEmptyString(status.type) === 'idle') return commit(reservation);
      return false;
    }

    const translatedTypes = translatedEvents.map((entry) => entry.type);
    if (translatedTypes.includes('session.error')) {
      cancelConversation(reservation.id);
      return false;
    }
    if (translatedTypes.includes('session.idle')) {
      return commit(reservation);
    }
    return false;
  };

  return {
    limit,
    getQuota,
    pendingCount,
    reserveConversation,
    cancelConversation,
    processStreamEvent,
  };
};

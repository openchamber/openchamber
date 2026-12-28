import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { parseErrorCode } from '../shared/error-parsing.js';
import { parseJsonNumber, parseJsonRecord, parseJsonValue } from '../shared/external-json.js';
import {
  EMPTY_HARNESS_CAPABILITIES,
  HarnessError,
  McpServerConfigSchema,
  type HarnessAttachment,
  type HarnessCommand,
  type HarnessErrorPayload,
  type HarnessPersistenceHandle,
  type HarnessPromptReceipt,
  type HarnessRequest,
  type HarnessRequestChoice,
  type HarnessSession,
  type HarnessSessionConfig,
  type HarnessTimelineEntry,
  type HarnessTimelineItem,
} from './contracts.js';

const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SESSION_STORE_SCHEMA_VERSION = 1;
const CORRUPT_SUFFIX = (now: number) => `.corrupt-${now}`;

const requestChoiceSchema: z.ZodType<HarnessRequestChoice> = z.object({
  id: z.string().min(1),
  label: z.string().optional(),
  description: z.string().optional(),
});

const requestSchema: z.ZodType<HarnessRequest> = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  createdAt: z.string().min(1),
  turnId: z.string().optional(),
  title: z.string().optional(),
  message: z.string().optional(),
  tool: z.object({
    name: z.string().optional(),
    input: z.record(z.string(), z.json()).optional(),
  }).optional(),
  choices: z.array(requestChoiceSchema).optional(),
});

const commandSchema: z.ZodType<HarnessCommand> = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  argumentHint: z.string().optional(),
  kind: z.string().optional(),
});

const errorPayloadSchema: z.ZodType<HarnessErrorPayload> = z.object({
  code: z.string().min(1),
  message: z.string(),
  details: z.record(z.string(), z.json()).optional(),
  diagnostic: z.string().optional(),
});

const configSchema: z.ZodType<HarnessSessionConfig> = z.object({
  directory: z.string().min(1),
  model: z.string().nullable().optional(),
  mode: z.string().nullable().optional(),
  thinkingOption: z.string().nullable().optional(),
  permissionMode: z.string().nullable().optional(),
  options: z.record(z.string(), z.json()).optional(),
  systemPrompt: z.string().optional(),
  appendSystemPrompt: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  mcpServers: z.record(z.string(), McpServerConfigSchema).optional(),
});

const capabilitiesSchema = z.record(z.string(), z.boolean()).transform((value) => ({
  ...EMPTY_HARNESS_CAPABILITIES,
  ...value,
}));

const sessionSchema: z.ZodType<HarnessSession> = z.object({
  id: z.string().min(1),
  harnessId: z.string().min(1),
  directory: z.string().min(1),
  title: z.string().nullable().optional(),
  status: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  config: configSchema,
  capabilities: capabilitiesSchema,
  pendingRequests: z.array(requestSchema).default([]),
  commands: z.array(commandSchema).optional(),
  lastError: errorPayloadSchema.optional(),
});

const bindingSchema: z.ZodType<HarnessPersistenceHandle> = z.object({
  harnessId: z.string().min(1),
  nativeSessionId: z.string().min(1),
  metadata: z.record(z.string(), z.json()).optional(),
});

const storedMetaSchema: z.ZodType<StoredHarnessSessionMeta> = z.object({
  schemaVersion: z.number().int(),
  session: sessionSchema,
  binding: bindingSchema,
  nextSeq: z.number().int().min(1),
  archivedAt: z.string().nullable().optional(),
  receipts: z.record(z.string(), z.object({
    accepted: z.literal(true),
    turnId: z.string().min(1),
    clientMessageId: z.string().optional(),
  })).optional(),
  requestHistory: z.array(z.record(z.string(), z.json())).optional(),
});

export interface StoredHarnessSessionMeta {
  schemaVersion: number;
  session: HarnessSession;
  binding: HarnessPersistenceHandle;
  nextSeq: number;
  archivedAt?: string | null | undefined;
  receipts?: Record<string, HarnessPromptReceipt> | undefined;
  requestHistory?: JsonObject[] | undefined;
}

type TimelineRecord =
  | { schemaVersion: number; kind: 'entry'; seq: number; turnId?: string | undefined; timestamp: string; item: HarnessTimelineItem }
  | { schemaVersion: number; kind: 'rewind'; retiredFromSeq: number; timestamp?: string | undefined };

const attachmentSchema: z.ZodType<HarnessAttachment> = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().optional(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
  path: z.string().optional(),
  metadata: z.record(z.string(), z.json()).optional(),
});

const timelineItemSchema: z.ZodType<HarnessTimelineItem> = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  timestamp: z.string().optional(),
  text: z.string().optional(),
  clientMessageId: z.string().optional(),
  attachments: z.array(attachmentSchema).optional(),
  steer: z.boolean().optional(),
  callId: z.string().optional(),
  name: z.string().optional(),
  status: z.string().optional(),
  input: z.json().optional(),
  output: z.json().optional(),
  error: z.string().optional(),
  mcp: z.object({ server: z.string(), tool: z.string() }).optional(),
  items: z.array(z.json()).optional(),
  message: z.string().optional(),
  code: z.string().optional(),
  tone: z.string().optional(),
  summary: z.string().optional(),
  rawType: z.string().optional(),
  data: z.json().optional(),
});

const timelineRecordSchema = z.object({
  schemaVersion: z.number().int(),
  kind: z.string().min(1),
  seq: z.number().int().optional(),
  turnId: z.string().optional(),
  timestamp: z.string().optional(),
  retiredFromSeq: z.number().int().optional(),
  item: timelineItemSchema.optional(),
});

const leaseSchema: z.ZodType<HarnessOwnerLease> = z.object({
  schemaVersion: z.number().int(),
  hostId: z.string().min(1),
  pid: z.number().int().positive(),
  processStartIdentity: z.string().min(1),
  startedAt: z.number(),
  heartbeatAt: z.number(),
  expiresAt: z.number(),
});

export interface HarnessOwnerLease {
  schemaVersion: number;
  hostId: string;
  pid: number;
  processStartIdentity: string;
  startedAt: number;
  heartbeatAt: number;
  expiresAt: number;
}

export interface HarnessStoreOptions {
  dataDir: string;
  fs?: Pick<typeof fs, 'mkdir' | 'readFile' | 'writeFile' | 'rename' | 'rm' | 'readdir' | 'appendFile' | 'stat' | 'chmod'>;
  now?: () => number;
  hostId?: string;
  pid?: number;
  leaseTtlMs?: number;
  staleLeaseMs?: number;
}

export interface HarnessTimelinePage {
  entries: HarnessTimelineEntry[];
  nextAfterSeq: number;
  hasMore: boolean;
}

const isMissing = (cause: unknown): boolean => parseErrorCode(cause) === 'ENOENT';

const isPermissionError = (cause: unknown): boolean => parseErrorCode(cause) === 'EPERM';

const processStartIdentity = (pid: number): string => {
  if (pid === process.pid) {
    return `${pid}-${new Date(Date.now() - process.uptime() * 1_000).toISOString()}`;
  }
  return `${pid}-unknown`;
};

const isPidAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (cause) {
    return isPermissionError(cause);
  }
};

export function createHarnessStore(options: HarnessStoreOptions) {
  const fsPromises = options.fs ?? fs;
  const now = options.now ?? (() => Date.now());
  const rootDir = path.join(options.dataDir, 'harness');
  const sessionsDir = path.join(rootDir, 'sessions');
  const hostId = options.hostId ?? `host-${process.pid}`;
  const pid = options.pid ?? process.pid;
  const leaseTtlMs = options.leaseTtlMs ?? 30_000;
  const staleLeaseMs = options.staleLeaseMs ?? 30_000;

  const sessionDir = (sessionId: string): string => {
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      throw new HarnessError(400, 'INVALID_INPUT', `Invalid session ID: ${sessionId}`);
    }
    return path.join(sessionsDir, sessionId);
  };
  const metaPath = (sessionId: string) => path.join(sessionDir(sessionId), 'meta.json');
  const timelinePath = (sessionId: string) => path.join(sessionDir(sessionId), 'timeline.jsonl');
  const ownerPath = (sessionId: string) => path.join(sessionDir(sessionId), 'owner.json');

  const writeJsonAtomic = async <Value>(filePath: string, value: Value) => {
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp-${process.pid}-${now()}-${Math.random().toString(16).slice(2)}`;
    await fsPromises.writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    try {
      await fsPromises.rename(temporaryPath, filePath);
    } catch (cause) {
      await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
      throw cause;
    }
  };

  const moveCorruptAside = async (filePath: string): Promise<string | null> => {
    const target = `${filePath}${CORRUPT_SUFFIX(now())}`;
    try {
      await fsPromises.rename(filePath, target);
      return target;
    } catch {
      return null;
    }
  };

  const readMeta = async (sessionId: string): Promise<StoredHarnessSessionMeta | null> => {
    let text: string;
    try {
      text = await fsPromises.readFile(metaPath(sessionId), 'utf8');
    } catch (cause) {
      if (isMissing(cause)) return null;
      throw new HarnessError(500, 'SESSION_STORE_FAILED', `Could not read session metadata for ${sessionId}`, { cause });
    }
    let raw: JsonValue | null = null;
    try {
      raw = parseJsonValue(JSON.parse(text));
    } catch (cause) {
      raw = null;
      const moved = await moveCorruptAside(metaPath(sessionId));
      throw new HarnessError(500, 'SESSION_STORE_FAILED', `Session metadata for ${sessionId} is corrupt${moved ? ` and was moved to ${path.basename(moved)}` : ''}`, { cause });
    }
    const record = parseJsonRecord(raw);
    const version = record ? parseJsonNumber(record.schemaVersion) : null;
    if (version !== null && version > SESSION_STORE_SCHEMA_VERSION) {
      throw new HarnessError(500, 'HARNESS_STORE_VERSION_UNSUPPORTED', `Session metadata for ${sessionId} uses newer schema version ${version}`);
    }
    const parsed = storedMetaSchema.safeParse(raw);
    if (!parsed.success) {
      const moved = await moveCorruptAside(metaPath(sessionId));
      throw new HarnessError(500, 'SESSION_STORE_FAILED', `Session metadata for ${sessionId} is invalid${moved ? ` and was moved to ${path.basename(moved)}` : ''}`);
    }
    return parsed.data;
  };

  const writeMeta = async (meta: StoredHarnessSessionMeta): Promise<void> => {
    await writeJsonAtomic(metaPath(meta.session.id), meta);
  };

  const readTimelineRecords = async (sessionId: string): Promise<TimelineRecord[]> => {
    let text: string;
    try {
      text = await fsPromises.readFile(timelinePath(sessionId), 'utf8');
    } catch (cause) {
      if (isMissing(cause)) return [];
      throw new HarnessError(500, 'SESSION_STORE_FAILED', `Could not read timeline for ${sessionId}`, { cause });
    }
    const records: TimelineRecord[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let raw: JsonValue | null = null;
      try {
        raw = parseJsonValue(JSON.parse(line));
      } catch (cause) {
        await moveCorruptAside(timelinePath(sessionId));
        throw new HarnessError(500, 'SESSION_STORE_FAILED', `Timeline for ${sessionId} is corrupt and was moved aside`, { cause });
      }
      if (raw === null) {
        await moveCorruptAside(timelinePath(sessionId));
        throw new HarnessError(500, 'SESSION_STORE_FAILED', `Timeline for ${sessionId} contains an invalid record`);
      }
      const parsed = timelineRecordSchema.safeParse(raw);
      if (!parsed.success) {
        await moveCorruptAside(timelinePath(sessionId));
        throw new HarnessError(500, 'SESSION_STORE_FAILED', `Timeline for ${sessionId} contains an invalid record`);
      }
      const record = parsed.data;
      if (record.schemaVersion > SESSION_STORE_SCHEMA_VERSION) {
        throw new HarnessError(500, 'HARNESS_STORE_VERSION_UNSUPPORTED', `Timeline for ${sessionId} uses newer schema version ${record.schemaVersion}`);
      }
      if (record.kind === 'rewind' && record.retiredFromSeq !== undefined) {
        const rewind: TimelineRecord = { schemaVersion: SESSION_STORE_SCHEMA_VERSION, kind: 'rewind', retiredFromSeq: record.retiredFromSeq };
        if (record.timestamp !== undefined) rewind.timestamp = record.timestamp;
        records.push(rewind);
      } else if (record.kind === 'entry' && record.seq !== undefined && record.timestamp !== undefined && record.item) {
        const entry: TimelineRecord = {
          schemaVersion: SESSION_STORE_SCHEMA_VERSION,
          kind: 'entry',
          seq: record.seq,
          timestamp: record.timestamp,
          item: record.item,
        };
        if (record.turnId !== undefined) entry.turnId = record.turnId;
        records.push(entry);
      }
    }
    return records;
  };

  const activeTimeline = (records: readonly TimelineRecord[]): HarnessTimelineEntry[] => {
    const byItemId = new Map<string, HarnessTimelineEntry>();
    for (const record of records) {
      if (record.kind === 'rewind') {
        for (const [itemId, entry] of byItemId) {
          if (entry.seq >= record.retiredFromSeq) byItemId.delete(itemId);
        }
        continue;
      }
      const existing = byItemId.get(record.item.id);
      if (existing) {
        byItemId.set(record.item.id, { ...existing, item: record.item, timestamp: record.timestamp });
      } else {
        byItemId.set(record.item.id, {
          seq: record.seq,
          turnId: record.turnId,
          timestamp: record.timestamp,
          item: record.item,
        });
      }
    }
    return [...byItemId.values()].sort((left, right) => left.seq - right.seq);
  };

  const readTimeline = async (sessionId: string): Promise<HarnessTimelineEntry[]> => activeTimeline(await readTimelineRecords(sessionId));

  const listTimelinePage = async (sessionId: string, afterSeq = 0, limit = 100): Promise<HarnessTimelinePage> => {
    const active = await readTimeline(sessionId);
    const remaining = active.filter((entry) => entry.seq > afterSeq);
    const entries = remaining.slice(0, limit);
    const nextAfterSeq = entries.at(-1)?.seq ?? afterSeq;
    const hasMore = remaining.length > entries.length;
    return { entries, nextAfterSeq, hasMore };
  };

  const appendTimelineRecord = async (sessionId: string, record: TimelineRecord): Promise<void> => {
    await fsPromises.mkdir(sessionDir(sessionId), { recursive: true });
    await fsPromises.appendFile(timelinePath(sessionId), `${JSON.stringify(record)}\n`, 'utf8');
  };

  const appendTimelineEntry = async (sessionId: string, entry: HarnessTimelineEntry): Promise<void> => {
    await appendTimelineRecord(sessionId, {
      schemaVersion: SESSION_STORE_SCHEMA_VERSION,
      kind: 'entry',
      seq: entry.seq,
      turnId: entry.turnId,
      timestamp: entry.timestamp,
      item: entry.item,
    });
  };

  const appendRewind = async (sessionId: string, retiredFromSeq: number): Promise<void> => {
    await appendTimelineRecord(sessionId, {
      schemaVersion: SESSION_STORE_SCHEMA_VERSION,
      kind: 'rewind',
      retiredFromSeq,
      timestamp: new Date(now()).toISOString(),
    });
  };

  const createSession = async (meta: StoredHarnessSessionMeta): Promise<void> => {
    await fsPromises.mkdir(sessionDir(meta.session.id), { recursive: true });
    await writeMeta(meta);
    const existing = await fsPromises.readFile(timelinePath(meta.session.id), 'utf8').catch((cause) => {
      if (isMissing(cause)) return null;
      throw cause;
    });
    if (existing === null) await fsPromises.writeFile(timelinePath(meta.session.id), '', 'utf8');
  };

  const listSessions = async (): Promise<StoredHarnessSessionMeta[]> => {
    let entries: string[];
    try {
      entries = await fsPromises.readdir(sessionsDir);
    } catch (cause) {
      if (isMissing(cause)) return [];
      throw new HarnessError(500, 'SESSION_STORE_FAILED', 'Could not list harness sessions', { cause });
    }
    const sessions: StoredHarnessSessionMeta[] = [];
    for (const entry of entries) {
      if (!SESSION_ID_PATTERN.test(entry)) continue;
      const meta = await readMeta(entry).catch(() => null);
      if (meta) sessions.push(meta);
    }
    return sessions;
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    await fsPromises.rm(sessionDir(sessionId), { recursive: true, force: true });
  };

  const readLease = async (sessionId: string): Promise<HarnessOwnerLease | null> => {
    let text: string;
    try {
      text = await fsPromises.readFile(ownerPath(sessionId), 'utf8');
    } catch (cause) {
      if (isMissing(cause)) return null;
      throw new HarnessError(500, 'SESSION_STORE_FAILED', `Could not read session owner lease for ${sessionId}`, { cause });
    }
    try {
      const parsed = leaseSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };

  const isLeaseLive = (lease: HarnessOwnerLease, currentTime: number): boolean => {
    if (lease.expiresAt <= currentTime) return false;
    if (lease.hostId === hostId && lease.pid === pid) return true;
    if (!isPidAlive(lease.pid)) return false;
    return currentTime - lease.heartbeatAt < staleLeaseMs;
  };

  const acquireLease = async (sessionId: string): Promise<HarnessOwnerLease> => {
    const currentTime = now();
    const existing = await readLease(sessionId);
    if (existing && !(existing.hostId === hostId && existing.pid === pid) && isLeaseLive(existing, currentTime)) {
      throw new HarnessError(409, 'SESSION_OWNED_ELSEWHERE', `Session ${sessionId} is owned by another OpenChamber host`, {
        details: { ownerHostId: existing.hostId, ownerPid: existing.pid },
      });
    }
    const lease: HarnessOwnerLease = existing
      ? { ...existing, hostId, pid, processStartIdentity: processStartIdentity(pid), heartbeatAt: currentTime, expiresAt: currentTime + leaseTtlMs }
      : { schemaVersion: SESSION_STORE_SCHEMA_VERSION, hostId, pid, processStartIdentity: processStartIdentity(pid), startedAt: currentTime, heartbeatAt: currentTime, expiresAt: currentTime + leaseTtlMs };
    await writeJsonAtomic(ownerPath(sessionId), lease);
    return lease;
  };

  const refreshLease = async (sessionId: string): Promise<HarnessOwnerLease | null> => {
    const existing = await readLease(sessionId);
    if (!existing) return null;
    if (existing.hostId !== hostId || existing.pid !== pid) {
      const currentTime = now();
      if (isLeaseLive(existing, currentTime)) {
        throw new HarnessError(409, 'SESSION_OWNED_ELSEWHERE', `Session ${sessionId} is owned by another OpenChamber host`);
      }
      return acquireLease(sessionId);
    }
    const currentTime = now();
    const lease = { ...existing, heartbeatAt: currentTime, expiresAt: currentTime + leaseTtlMs };
    await writeJsonAtomic(ownerPath(sessionId), lease);
    return lease;
  };

  const releaseLease = async (sessionId: string): Promise<void> => {
    const existing = await readLease(sessionId);
    if (!existing) return;
    if (existing.hostId !== hostId || existing.pid !== pid) return;
    await fsPromises.rm(ownerPath(sessionId), { force: true });
  };

  const generateSessionId = (): string => `hses_${randomUUID().replaceAll('-', '')}`;

  return {
    rootDir,
    sessionsDir,
    sessionDir,
    metaPath,
    timelinePath,
    ownerPath,
    now,
    hostId,
    pid,
    generateSessionId,
    readMeta,
    writeMeta,
    readTimeline,
    listTimelinePage,
    appendTimelineRecord,
    appendTimelineEntry,
    appendRewind,
    createSession,
    listSessions,
    deleteSession,
    readLease,
    acquireLease,
    refreshLease,
    releaseLease,
  };
}

export type HarnessStore = ReturnType<typeof createHarnessStore>;

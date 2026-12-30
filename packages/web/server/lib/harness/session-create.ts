import fs from 'node:fs/promises';
import path from 'node:path';
import {
  HarnessError,
  type HarnessRuntimeSession,
  type HarnessSession,
  type HarnessSessionConfig,
  type HarnessTimelineEntry,
} from './contracts.js';
import type { HarnessRegistry } from './registry.js';
import type { HarnessStore, StoredHarnessSessionMeta } from './store.js';
import type { RuntimeEntry } from './session-manager-helpers.js';
import {
  asSessionStoreError,
  defaultCapabilities,
  effectiveConfig,
  nowIso,
} from './session-manager-helpers.js';
import type { JsonValue } from '../shared/json-values.js';

export interface SessionCreationContext {
  registry: HarnessRegistry;
  store: HarnessStore;
  now: () => number;
  defaultPermissionMode: string;
  timelines: Map<string, Map<string, HarnessTimelineEntry>>;
  attachRuntime: (entry: RuntimeEntry) => void;
  publishSessionUpdated: (sessionId: string, session: HarnessSession) => void;
  publicSession: (sessionId: string, session: HarnessSession) => HarnessSession;
}

const validateDirectory = async (directory: string): Promise<string> => {
  const resolved = path.resolve(directory);
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) throw new Error('Not a directory');
  } catch (cause) {
    throw new HarnessError(400, 'INVALID_INPUT', `Session directory is not accessible: ${directory}`, { cause });
  }
  return resolved;
};

export function createHarnessSessionOperations(context: SessionCreationContext) {
  const { registry, store, now, defaultPermissionMode, timelines, attachRuntime, publishSessionUpdated, publicSession } = context;

  const createSession = async (input: {
    id?: string | undefined;
    harnessId: string;
    directory: string;
    title?: string | undefined;
    model?: string | undefined;
    mode?: string | undefined;
    thinkingOption?: string | undefined;
    permissionMode?: string | undefined;
    options?: Record<string, JsonValue> | undefined;
    systemPrompt?: string | undefined;
    appendSystemPrompt?: string[] | undefined;
    skills?: string[] | undefined;
    mcpServers?: HarnessSessionConfig['mcpServers'] | undefined;
  }): Promise<HarnessSession> => {
    const directory = await validateDirectory(input.directory);
    const resolved = await registry.resolveHarness(input.harnessId);
    const catalog = await registry.getCatalog(input.harnessId, { directory });
    if (input.mcpServers && Object.keys(input.mcpServers).length > 0 && !resolved.adapter.capabilities.supportsMcpServers) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', `${resolved.label} does not support MCP servers`);
    }
    const baseConfig: HarnessSessionConfig = {
      directory,
      systemPrompt: input.systemPrompt,
      appendSystemPrompt: input.appendSystemPrompt,
      skills: input.skills,
      mcpServers: input.mcpServers,
    };
    const config = effectiveConfig(baseConfig, catalog, {
      model: input.model,
      mode: input.mode,
      thinkingOption: input.thinkingOption,
      permissionMode: input.permissionMode,
      options: input.options,
      defaultPermissionMode,
    });
    const sessionId = input.id ?? store.generateSessionId();
    const createdAt = nowIso(now);
    let runtime: HarnessRuntimeSession;
    try {
      runtime = await resolved.adapter.createSession({
        sessionId,
        config,
        capabilities: defaultCapabilities(resolved.adapter),
      });
    } catch (cause) {
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    const runtimeConfig = runtime.config;
    const sessionConfig: HarnessSessionConfig = {
      ...config,
      model: runtimeConfig.model ?? config.model ?? null,
      mode: runtimeConfig.mode ?? config.mode ?? null,
      thinkingOption: runtimeConfig.thinkingOption ?? config.thinkingOption ?? null,
      permissionMode: runtimeConfig.permissionMode ?? config.permissionMode ?? null,
      options: { ...(runtimeConfig.options ?? config.options ?? {}) },
    };
    const session: HarnessSession = {
      id: sessionId,
      harnessId: resolved.id,
      directory,
      title: input.title ?? null,
      status: 'idle',
      createdAt,
      updatedAt: createdAt,
      config: sessionConfig,
      capabilities: { ...runtime.capabilities },
      pendingRequests: [],
    };
    if (runtime.commands) session.commands = runtime.commands;
    const meta: StoredHarnessSessionMeta = {
      schemaVersion: 1,
      session,
      binding: runtime.persistence,
      nextSeq: 1,
      archivedAt: null,
      receipts: {},
      requestHistory: [],
    };
    try {
      await store.createSession(meta);
      await store.acquireLease(sessionId);
    } catch (cause) {
      await runtime.close().catch(() => {});
      await store.deleteSession(sessionId).catch(() => {});
      throw asSessionStoreError(cause, 'create session store');
    }
    timelines.set(sessionId, new Map());
    const entry: RuntimeEntry = {
      sessionId,
      harnessId: resolved.id,
      adapter: resolved.adapter,
      runtime,
      unsubscribe: () => {},
      activeTurn: null,
      pendingRequests: new Map(),
      requestHistory: [],
      terminalTurnIds: new Set(),
    };
    if (runtime.commands) entry.commands = runtime.commands;
    attachRuntime(entry);
    publishSessionUpdated(sessionId, session);
    return publicSession(sessionId, session);
  };

  const listImportableSessions = async (input: { harnessId: string; directory?: string | undefined; query?: string | undefined; limit: number }) => {
    const resolved = await registry.resolveHarness(input.harnessId);
    if (!resolved.adapter.listImportableSessions) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not expose importable sessions');
    }
    return resolved.adapter.listImportableSessions(input);
  };

  const importSession = async (input: { harnessId: string; directory: string; nativeSessionId: string }): Promise<HarnessSession> => {
    const resolved = await registry.resolveHarness(input.harnessId);
    if (!resolved.adapter.importSession) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support session import');
    }
    const directory = await validateDirectory(input.directory);
    const sessionId = store.generateSessionId();
    const createdAt = nowIso(now);
    const baseConfig: HarnessSessionConfig = {
      directory,
      model: null,
      mode: null,
      thinkingOption: null,
      permissionMode: defaultPermissionMode,
      options: {},
    };
    let imported;
    try {
      imported = await resolved.adapter.importSession({
        sessionId,
        directory,
        nativeSessionId: input.nativeSessionId,
        config: baseConfig,
      });
    } catch (cause) {
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    const sessionConfig: HarnessSessionConfig = {
      ...baseConfig,
      ...imported.config,
      directory,
      model: imported.runtime.config.model ?? imported.config.model ?? null,
      mode: imported.runtime.config.mode ?? imported.config.mode ?? null,
      thinkingOption: imported.runtime.config.thinkingOption ?? imported.config.thinkingOption ?? null,
      permissionMode: imported.runtime.config.permissionMode ?? imported.config.permissionMode ?? defaultPermissionMode,
      options: { ...(imported.runtime.config.options ?? imported.config.options ?? {}) },
    };
    const session: HarnessSession = {
      id: sessionId,
      harnessId: resolved.id,
      directory,
      title: null,
      status: 'idle',
      createdAt,
      updatedAt: createdAt,
      config: sessionConfig,
      capabilities: { ...imported.capabilities },
      pendingRequests: [],
    };
    if (imported.runtime.commands) session.commands = imported.runtime.commands;
    const meta: StoredHarnessSessionMeta = {
      schemaVersion: 1,
      session,
      binding: imported.runtime.persistence,
      nextSeq: 1,
      archivedAt: null,
      receipts: {},
      requestHistory: [],
    };
    const cache = new Map<string, HarnessTimelineEntry>();
    for (const entry of imported.timeline) {
      if (cache.has(entry.item.id)) continue;
      const seq = meta.nextSeq;
      meta.nextSeq = seq + 1;
      const stored: HarnessTimelineEntry = { seq, turnId: entry.turnId, timestamp: entry.timestamp, item: entry.item };
      cache.set(entry.item.id, stored);
      try {
        await store.appendTimelineEntry(sessionId, stored);
      } catch (cause) {
        await imported.runtime.close().catch(() => {});
        await store.deleteSession(sessionId).catch(() => {});
        throw asSessionStoreError(cause, 'import session timeline');
      }
    }
    try {
      await store.createSession(meta);
      await store.acquireLease(sessionId);
    } catch (cause) {
      await imported.runtime.close().catch(() => {});
      await store.deleteSession(sessionId).catch(() => {});
      throw asSessionStoreError(cause, 'import session store');
    }
    timelines.set(sessionId, cache);
    const entry: RuntimeEntry = {
      sessionId,
      harnessId: resolved.id,
      adapter: resolved.adapter,
      runtime: imported.runtime,
      unsubscribe: () => {},
      activeTurn: null,
      pendingRequests: new Map(),
      requestHistory: [],
      terminalTurnIds: new Set(),
    };
    if (imported.runtime.commands) entry.commands = imported.runtime.commands;
    attachRuntime(entry);
    publishSessionUpdated(sessionId, session);
    return publicSession(sessionId, session);
  };

  return { createSession, listImportableSessions, importSession };
}

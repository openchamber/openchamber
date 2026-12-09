import path from 'node:path';

import { z } from 'zod';

import {
  createDdExecution,
  createDdRuntime,
  createDdStore,
  createOpencodeHttpClient,
  registerDdRoutes,
} from '@maduoduo/chamber/server/dd/index.js';
import {
  createFeishuClient,
  createFeishuLongConnection,
  createFeishuRuntime,
  createFeishuStore,
  registerFeishuRoutes,
} from '@maduoduo/chamber/server/feishu/index.js';
import type { DdRuntime } from '@maduoduo/chamber/server/dd/index.js';
import type { FeishuRuntime } from '@maduoduo/chamber/server/feishu/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';

export interface CommunityPermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
  metadata?: JsonValue;
  source?: JsonValue;
  message?: string;
}

const permissionEventSchema = z.object({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  action: z.string().min(1),
  resources: z.array(z.string()).optional(),
  metadata: z.json().optional(),
  source: z.json().optional(),
  message: z.string().optional(),
});

export const parsePermissionEvent = (value: JsonValue): CommunityPermissionRequest | null => {
  const parsed = permissionEventSchema.safeParse(value);
  if (!parsed.success) return null;
  const request: CommunityPermissionRequest = {
    id: parsed.data.id,
    sessionID: parsed.data.sessionID,
    permission: parsed.data.action,
    patterns: parsed.data.resources ?? [],
  };
  if (parsed.data.metadata !== undefined) request.metadata = parsed.data.metadata;
  if (parsed.data.source !== undefined) request.source = parsed.data.source;
  if (parsed.data.message !== undefined) request.message = parsed.data.message;
  return request;
};

export interface CommunityRuntimeOptions {
  dataDir: string;
  buildOpenCodeUrl: (path: string, prefix?: string | null) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  getDefaultModel: () => Promise<string>;
  getPublicBaseUrl: () => string;
  isSessionAutoAccepting: (sessionId: string, directory?: string) => Promise<boolean> | boolean;
  logger?: Pick<Console, 'error' | 'warn'>;
}

export interface CommunityRuntime {
  dd: DdRuntime;
  feishu: FeishuRuntime;
  registerRoutes: (app: Application) => void;
  handlePermissionAsked: (request: CommunityPermissionRequest, directory?: string) => Promise<boolean>;
  stop: () => void;
}

export const createCommunityRuntime = (options: CommunityRuntimeOptions): CommunityRuntime => {
  const logger = options.logger ?? console;
  const feishuStore = createFeishuStore({ filePath: path.join(options.dataDir, 'feishu.json') });
  const feishuClient = createFeishuClient();
  const longConnection = createFeishuLongConnection({ logger });
  const feishu = createFeishuRuntime({
    store: feishuStore,
    client: feishuClient,
    longConnection,
    logger,
    getPublicBaseUrl: options.getPublicBaseUrl,
  });

  const ddStore = createDdStore({ filePath: path.join(options.dataDir, 'dd-bridge.json') });
  const opencode = createOpencodeHttpClient({
    buildOpenCodeUrl: options.buildOpenCodeUrl,
    getOpenCodeAuthHeaders: options.getOpenCodeAuthHeaders,
  });
  const execution = createDdExecution({ opencode, logger });
  const dd = createDdRuntime({
    ddStore,
    feishuStore,
    feishuClient,
    execution,
    logger,
    getPublicBaseUrl: options.getPublicBaseUrl,
    isSessionAutoAccepting: options.isSessionAutoAccepting,
    getDefaultModel: options.getDefaultModel,
    getSession: (sessionId, directory) => opencode.getSession(sessionId, directory),
    getFeishuStatus: () => longConnection.getStatus(),
  });

  feishu.setMessageHandler((incoming) => dd.handleIncoming({
    openId: incoming.openId,
    chatId: incoming.chatId,
    chatType: incoming.chatType,
    messageId: incoming.messageId,
    eventId: incoming.eventId,
    text: incoming.text,
  }));
  feishu.setCardActionHandler(async (data) => {
    await dd.handleCardAction(data);
  });

  const syncPersistent = (): void => {
    const config = feishu.getConfig();
    feishu.setPersistent(Boolean(dd.getConfig().enabled && config.appId && config.appSecret));
  };
  syncPersistent();

  return {
    dd,
    feishu,
    registerRoutes: (app) => {
      registerDdRoutes(app, { ddRuntime: dd, onConfigChange: syncPersistent });
      registerFeishuRoutes(app, { feishuRuntime: feishu });
    },    handlePermissionAsked: (request, directory) => dd.handlePermissionAsked(request, directory),
    stop: () => longConnection.stop(),
  };
};

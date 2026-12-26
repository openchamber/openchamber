import {
  GUEST_BLOCKS_MAX, GUEST_INLINE_WIDGETS_MAX, GUEST_BLOCK_ARGS_MAX, GUEST_BLOCK_ARG_NAME, GUEST_BLOCK_DESCRIPTION_MAX, GUEST_BLOCK_HEIGHT_MAX, GUEST_BLOCK_NAME,
  GUEST_PROVIDER_LOGO_BYTES_MAX, GUEST_REQUEST_RESPONSE_MAX, isOpenChamberLocale,
  GUEST_GENERATE_TIMEOUT_MS, GUEST_GENERATE_PROMPT_MAX, GUEST_GENERATE_SYSTEM_MAX, GUEST_GENERATE_OUTPUT_TOKENS_MAX,
  GUEST_STATUS_VIEW_ICON, GUEST_TONES, SERVICE_MARKS_MAX, SERVICE_MARK_TEXT_MAX, SERVICE_MARK_URL_MAX,
} from '@openchamber/sdk';
import { actionsSchema, commandsSchema, guestBlockArgNamesSchema, guestIconPacksSchema, guestMessageSchema, guestProviderLogosSchema, guestToolsSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import type { JsonValue } from '../event-stream/contracts.js';
import { rebuildPublicInlineWidget, rebuildPublicLinks } from '../guests/links.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';
import { NodeError } from './errors.js';
import { startMachineGuestSession } from './guest-session.js';
import type { NodesHost } from './host.js';
import { NODE_ID } from './registry.js';
import { readAnswerBytes, readAnswerText } from './transport.js';

const ROUTE = '/api/openchamber/nodes/:id/guests';
const TIMEOUT_MS = 20_000;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_ICON_BYTES = 64 * 1024;
const ICON_TIMEOUT_MS = 5_000;
const MAX_CALL_BYTES = 2 * GUEST_REQUEST_RESPONSE_MAX;
const MAX_GUESTS = 100;

export const GUEST_ID = /^[a-z][a-z0-9-]{0,63}$/;
const CONTENT_TYPE = /^[a-z0-9.+-]{1,64}\/[a-z0-9.+-]{1,64}$/;
const PACKAGE_FILE = /^(?:[\w@-][\w.@-]*\/){0,16}[\w@-][\w.@-]*\.[a-z0-9]{1,8}$/i;

const text = z.string().min(1).max(200);

const linksSchema = z.object({
  action: z.literal('open'),
  keys: z.array(z.string()),
  urls: z.object({
    origin: z.string(),
    identifierPattern: z.string(),
    patterns: z.array(z.object({ path: z.string(), query: z.object({ name: z.string() }).optional() })),
  }).nullable(),
}).transform((links, ctx) => {
  const rebuilt = rebuildPublicLinks(links);
  if (rebuilt) return rebuilt;
  ctx.addIssue({ code: 'custom', message: 'No extension declares such links' });
  return z.NEVER;
});

const inlineWidgetSchema = z.object({
  name: z.string(),
  description: z.string(),
  args: z.array(z.string()),
  urls: z.object({
    origin: z.string(),
    identifierPattern: z.string(),
    patterns: z.array(z.object({ path: z.string(), query: z.object({ name: z.string() }).optional() })),
  }).nullable(),
  widget: z.json(),
  content: z.boolean(),
}).transform((widget, ctx) => {
  const rebuilt = rebuildPublicInlineWidget(widget);
  if (rebuilt) return rebuilt;
  ctx.addIssue({ code: 'custom', message: 'No extension declares such an inline widget' });
  return z.NEVER;
});

const blockSchema = z.object({
  name: z.string().regex(GUEST_BLOCK_NAME),
  description: z.string().min(1).max(GUEST_BLOCK_DESCRIPTION_MAX),
  args: z.array(z.string().regex(GUEST_BLOCK_ARG_NAME)).max(GUEST_BLOCK_ARGS_MAX),
  jsonArgs: guestBlockArgNamesSchema.optional().catch(undefined),
  entry: z.string().max(500).regex(PACKAGE_FILE),
  height: z.number().int().positive().max(GUEST_BLOCK_HEIGHT_MAX).optional(),
  answers: z.boolean().optional(),
}).transform((block) => block.jsonArgs?.some((arg) => !block.args.includes(arg))
  ? { ...block, jsonArgs: undefined }
  : block);

const guestSchema = z.object({
  id: z.string().regex(GUEST_ID),
  storageId: z.string().min(1).max(128).optional(),
  name: text,
  icon: text,
  entry: z.string().regex(PACKAGE_FILE).optional(),
  backgroundEntry: z.string().max(500).regex(PACKAGE_FILE).optional().catch(undefined),
  actions: actionsSchema.optional().catch(undefined),
  commands: commandsSchema.optional().catch(undefined),
  entryMobile: z.literal(true).optional(),
  version: text.optional(),
  revision: z.number().optional(),
  enabled: z.boolean().optional(),
  folders: z.array(z.string().max(4_096)).max(100).optional(),
  links: linksSchema.optional().catch(undefined),
  tools: guestToolsSchema.optional().catch(undefined),
  toolLinkSettings: z.record(z.string().regex(GUEST_ID), z.string().min(1).max(2_000)).optional().catch(undefined),
  providerLogos: guestProviderLogosSchema.optional().catch(undefined),
  iconPacks: guestIconPacksSchema.optional().catch(undefined),
  blocks: z.array(blockSchema).max(GUEST_BLOCKS_MAX).optional().catch(undefined),
  inlineWidgets: z.array(inlineWidgetSchema).max(GUEST_INLINE_WIDGETS_MAX).optional().catch(undefined),
  marks: z.literal(true).optional().catch(undefined),
  capabilities: z.object({ requested: z.array(text).max(64), granted: z.array(text).max(64) }),
}).transform((guest) => (guest.entry ? guest : { ...guest, links: undefined }));

const catalogSchema = z.object({ guests: z.array(z.unknown()).max(MAX_GUESTS) });

const markSchema = z.object({
  guestId: z.string().regex(GUEST_ID),
  target: z.union([
    z.object({ sessionId: z.string().min(1).max(256) }),
    z.object({ directory: z.string().min(1).max(4_096), branch: z.string().min(1).max(256).optional() }),
  ]),
  mark: z.object({
    icon: z.string().regex(GUEST_STATUS_VIEW_ICON),
    tone: z.enum(GUEST_TONES),
    text: z.string().trim().min(1).max(SERVICE_MARK_TEXT_MAX),
    url: z.string().max(SERVICE_MARK_URL_MAX).optional().catch(undefined),
  }),
});
const marksSchema = z.object({ marks: z.array(z.unknown()).max(MAX_GUESTS * SERVICE_MARKS_MAX) });

const chatPermissionSchema = z.union([z.object({ allowed: z.boolean(), storageId: z.string().min(1).max(128) }), z.object({ allowed: z.null() })]);

const fileSchema = z.object({
  path: z.string().max(500).regex(PACKAGE_FILE),
  icon: z.literal(true).optional(),
  logo: z.enum(['light', 'dark']).optional(),
});

const callSchema = z.discriminatedUnion('call', [
  z.object({ call: z.literal('service'), payload: z.record(z.string(), z.json()) }),
  z.object({ call: z.literal('storage'), payload: z.record(z.string(), z.json()) }),
  z.object({ call: z.literal('service-status') }),
  z.object({ call: z.literal('inline-widget-content'), payload: z.record(z.string(), z.json()) }),
  z.object({ call: z.literal('inline-widget-action'), payload: z.record(z.string(), z.json()) }),
]);

const CALLS = {
  service: { method: 'POST', path: 'service/request' },
  storage: { method: 'POST', path: 'storage' },
  'service-status': { method: 'GET', path: 'service/status' },
  'inline-widget-content': { method: 'POST', path: 'inline-widgets/content' },
  'inline-widget-action': { method: 'POST', path: 'inline-widgets/action' },
} as const;

const targetSchema = z.object({ id: z.string().regex(NODE_ID), guestId: z.string().regex(GUEST_ID).optional() });

const readJson = (value: string): JsonValue => {
  try {
    return JSON.parse(value);
  } catch {
    throw new NodeError('node_unreachable', 'The machine sent an answer the hub cannot read');
  }
};

export function registerNodeGuestRoutes(app: Application, { express, getHost, blockedMessage, isHubCaller, fail }: {
  express: ExpressFactory;
  getHost: () => NodesHost | null;
  blockedMessage: string;
  isHubCaller: (req: Request) => Promise<boolean>;
  fail: (res: Response, error: Error) => void;
}) {
  const withMachine = (work: (context: { req: Request; res: Response; nodeId: string; guestId: string; host: NodesHost }) => Promise<void>, { wants = true } = {}) => (req: Request, res: Response) => {
    const host = getHost();
    if (!host) {
      res.status(403).json({ error: blockedMessage, code: 'enterprise_mode' });
      return;
    }
    const target = targetSchema.safeParse(req.params);
    if (!target.success) {
      res.status(400).json({ error: 'Name a machine and an extension', code: 'invalid_request' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    void (async () => {
      if (await isHubCaller(req)) {
        res.status(403).json({ error: 'A machine does not pass requests on to its own machines', code: 'hub_internal_only' });
        return;
      }
      if (!await host.isKnown(target.data.id)) {
        res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
        return;
      }
      if (wants) host.want(target.data.id);
      await work({ req, res, host, nodeId: target.data.id, guestId: target.data.guestId ?? '' });
    })().catch((error) => fail(res, error instanceof Error ? error : new Error(String(error))));
  };

  const catalogOf = async (host: NodesHost, nodeId: string) => {
    const answer = await host.request(nodeId, { path: '/api/guests', headers: { accept: 'application/json' }, timeoutMs: TIMEOUT_MS });
    const body = await readAnswerText(answer.body, MAX_CALL_BYTES);
    if (answer.status !== 200) throw new NodeError('node_unreachable', `The machine answered its extension list with ${answer.status}`);
    const catalog = catalogSchema.safeParse(readJson(body));
    if (!catalog.success) throw new NodeError('node_unreachable', 'The machine sent an extension list the hub cannot read');
    return catalog.data.guests.flatMap((row) => guestSchema.safeParse(row).data ?? []);
  };
  app.get(ROUTE, withMachine(async ({ res, host, nodeId }) => {
    res.json({ guests: await catalogOf(host, nodeId) });
  }));

  app.get(`${ROUTE}/marks`, withMachine(async ({ res, host, nodeId }) => {
    const answer = await host.request(nodeId, { path: '/api/guests/marks', headers: { accept: 'application/json' }, timeoutMs: TIMEOUT_MS });
    const body = await readAnswerText(answer.body, MAX_CALL_BYTES);
    if (answer.status !== 200) throw new NodeError('node_unreachable', `The machine answered its sidebar marks with ${answer.status}`);
    const list = marksSchema.safeParse(readJson(body));
    if (!list.success) throw new NodeError('node_unreachable', 'The machine sent sidebar marks the hub cannot read');
    res.json({ marks: list.data.marks.flatMap((entry) => markSchema.safeParse(entry).data ?? []) });
  }, { wants: false }));

  app.get(`${ROUTE}/chat-permissions`, withMachine(async ({ res, host, nodeId }) => {
    res.json(await host.extensionChatPermissions(nodeId));
  }));

  app.put(`${ROUTE}/:guestId/chat-permission`, express.json({ limit: '1kb' }), withMachine(async ({ req, res, host, nodeId, guestId }) => {
    const parsed = chatPermissionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_permission' });
      return;
    }
    const node = await host.setExtensionChatPermission(nodeId, guestId, parsed.data.allowed === null ? null : parsed.data);
    res.status(node ? 200 : 404).json({ saved: Boolean(node) });
  }));

  app.post(`${ROUTE}/:guestId/file`, express.json({ limit: '8kb' }), withMachine(async ({ req, res, host, nodeId, guestId }) => {
    const parsed = fileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name a file of the extension', code: 'invalid_request' });
      return;
    }
    const { path, icon, logo } = parsed.data;
    const answer = await host.request(nodeId, { path: `/api/guests/${guestId}/${path}${logo ? `?theme=${logo}` : ''}`, timeoutMs: icon ? ICON_TIMEOUT_MS : TIMEOUT_MS });
    const bytes = await readAnswerBytes(answer.body, icon ? MAX_ICON_BYTES : logo ? GUEST_PROVIDER_LOGO_BYTES_MAX : MAX_FILE_BYTES);
    if (answer.status !== 200) {
      res.status(404).json({ error: 'The machine has no such file', code: 'not_found' });
      return;
    }
    const type = String(answer.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    res.setHeader('X-OpenChamber-File-Type', CONTENT_TYPE.test(type) ? type : 'application/octet-stream');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.status(200).send(bytes);
  }));

  app.post(`${ROUTE}/:guestId/call`, express.json({ limit: '80kb' }), withMachine(async ({ req, res, host, nodeId, guestId }) => {
    const parsed = callSchema.safeParse(req.body);
    const { locale } = req.query;
    if (!parsed.success) {
      res.status(400).json({ error: 'HOST_REJECTED', message: 'The hub does not pass this call on to a machine.' });
      return;
    }
    const call = CALLS[parsed.data.call];
    const body = 'payload' in parsed.data ? Buffer.from(JSON.stringify(parsed.data.payload), 'utf8') : null;
    const answer = await host.request(nodeId, {
      method: call.method,
      path: `/api/guests/${guestId}/${call.path}${isOpenChamberLocale(locale) ? `?locale=${locale}` : ''}`,
      headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
      body,
      timeoutMs: TIMEOUT_MS,
    });
    res.status(answer.status === 200 ? 200 : 502).json(readJson(await readAnswerText(answer.body, MAX_CALL_BYTES)));
  }));

  app.post(`${ROUTE}/:guestId/start-session`, express.json({ limit: '128kb' }), withMachine(async ({ req, res, host, nodeId, guestId }) => {
    const request = z.object({ directory: z.string().min(1).max(4096), message: guestMessageSchema }).safeParse(req.body);
    if (!request.success || request.data.message.type !== 'start-session') {
      res.status(400).json({ error: 'HOST_REJECTED' });
      return;
    }
    const grant = (await host.extensionChatPermissions(nodeId))[guestId];
    if (!grant?.allowed) {
      res.status(403).json({ error: 'UNSUPPORTED' });
      return;
    }
    try {
      res.json(await startMachineGuestSession(host, { nodeId, guestId, storageId: grant.storageId, directory: request.data.directory }, request.data.message.payload));
    } catch (error) {
      if (!(error instanceof NodeError)) throw error;
      res.status(400).json({ error: error.code, message: error.message });
    }
  }));

  app.post(`${ROUTE}/:guestId/generate`, express.json({ limit: '512kb' }), withMachine(async ({ req, res, host, nodeId, guestId }) => {
    const permissions = await host.extensionChatPermissions(nodeId);
    const grant = permissions[guestId];
    const installation = grant?.allowed && (await catalogOf(host, nodeId)).find((guest) => guest.id === guestId);
    const current = installation && (await host.extensionChatPermissions(nodeId))[guestId];
    if (!current || !current.allowed || !installation || current.storageId !== installation.storageId || grant?.storageId !== current.storageId) {
      res.status(403).json({ error: 'UNSUPPORTED' });
      return;
    }
    const request = z.object({
      prompt: z.string().min(1).max(GUEST_GENERATE_PROMPT_MAX),
      system: z.string().max(GUEST_GENERATE_SYSTEM_MAX).optional(),
      maxOutputTokens: z.number().int().positive().max(GUEST_GENERATE_OUTPUT_TOKENS_MAX).optional(),
    }).safeParse(req.body);
    if (!request.success) {
      res.status(400).json({ error: 'HOST_REJECTED' });
      return;
    }
    const answer = await host.request(nodeId, {
      method: 'POST', path: `/api/guests/${guestId}/generate`,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify(request.data)), timeoutMs: GUEST_GENERATE_TIMEOUT_MS,
    });
    res.status(answer.status === 200 ? 200 : 502).json(readJson(await readAnswerText(answer.body, MAX_CALL_BYTES)));
  }));
}

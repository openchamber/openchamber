import * as sdk from '@openchamber/sdk';
import { actionsSchema, commandsSchema, guestBlockArgNamesSchema, guestIconPacksSchema, guestMessageSchema,
  guestProviderLogosSchema, guestToolsSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import type * as API from '../../../contracts/lib/nodes/guests.js';
import type { NodesHost } from '../../../contracts/lib/nodes/host.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { rebuildPublicInlineWidget, rebuildPublicLinks } from '../guests/links.js';
import { readAnswerBytes, readAnswerText } from '../../machine-answer.js';
import { NODE_ID } from './registry.js';
import { NodeError } from './errors.js';
import { startMachineGuestSession } from './guest-session.js';

export const GUEST_ID = /^[a-z][a-z0-9-]{0,63}$/;
const id = z.string().regex(GUEST_ID);
const target = z.object({ id: z.string().regex(NODE_ID), guestId: id.optional() });
const filename = z.string().regex(/^(?:[\w@-][\w.@-]*\/){0,16}[\w@-][\w.@-]*\.[a-z0-9]{1,8}$/i);
const storageId = z.string().min(1).max(128);
const text = z.string().min(1).max(200);
const urls = z.object({
  origin: z.string(), identifierPattern: z.string(),
  patterns: z.array(z.object({ path: z.string(), query: z.object({ name: z.string() }).optional() })),
}).nullable();
const links = z.object({ action: z.literal('open'), keys: z.array(z.string()), urls })
  .transform(rebuildPublicLinks).transform(value => value ?? undefined);
const widget = z.object({ name: z.string(), description: z.string(), args: z.array(z.string()),
  urls, content: z.boolean(), widget: z.json() }).transform(rebuildPublicInlineWidget)
  .refine(value => value !== null);
const block = z.object({
  name: z.string().regex(sdk.GUEST_BLOCK_NAME),
  description: z.string().min(1).max(sdk.GUEST_BLOCK_DESCRIPTION_MAX),
  args: z.array(z.string().regex(sdk.GUEST_BLOCK_ARG_NAME)).max(sdk.GUEST_BLOCK_ARGS_MAX),
  jsonArgs: guestBlockArgNamesSchema.optional().catch(undefined),
  entry: filename.max(500), answers: z.boolean().optional(),
  height: z.number().int().positive().max(sdk.GUEST_BLOCK_HEIGHT_MAX).optional(),
}).transform(value => value.jsonArgs?.every(key => value.args.includes(key)) === false ? { ...value, jsonArgs: undefined } : value);
const guest = z.object({
  id, storageId: storageId.optional(), name: text, icon: text, entry: filename.optional(),
  backgroundEntry: filename.max(500).optional().catch(undefined), entryMobile: z.literal(true).optional(),
  version: text.optional(), revision: z.number().optional(), enabled: z.boolean().optional(),
  folders: z.array(z.string().max(4096)).max(100).optional(),
  capabilities: z.object({ requested: z.array(text).max(64), granted: z.array(text).max(64) }),
  actions: actionsSchema.optional().catch(undefined), commands: commandsSchema.optional().catch(undefined),
  tools: guestToolsSchema.optional().catch(undefined), links: links.optional().catch(undefined),
  toolLinkSettings: z.record(id, z.string().min(1).max(2000)).optional().catch(undefined),
  providerLogos: guestProviderLogosSchema.optional().catch(undefined), iconPacks: guestIconPacksSchema.optional().catch(undefined),
  blocks: z.array(block).max(sdk.GUEST_BLOCKS_MAX).optional().catch(undefined),
  inlineWidgets: z.array(widget).max(sdk.GUEST_INLINE_WIDGETS_MAX).optional().catch(undefined),
}).transform(value => value.entry ? value : { ...value, links: undefined });
const catalog = z.object({ guests: z.array(z.unknown()).max(100) });
const permission = z.union([z.object({ allowed: z.null() }), z.object({ allowed: z.boolean(), storageId })]);
const file = z.object({ path: filename.max(500), icon: z.literal(true).optional(), logo: z.enum(['light', 'dark']).optional() });
const payload = z.record(z.string(), z.json());
const call = z.union([
  z.object({ call: z.literal('service-status') }),
  z.object({ call: z.enum(['service', 'storage', 'inline-widget-action', 'inline-widget-content']), payload }),
]);
const paths = { service: 'service/request', storage: 'storage', 'service-status': 'service/status',
  'inline-widget-action': 'inline-widgets/action', 'inline-widget-content': 'inline-widgets/content' };
const start = z.object({ directory: z.string().min(1).max(4096), message: guestMessageSchema });
const generate = z.object({
  prompt: z.string().min(1).max(sdk.GUEST_GENERATE_PROMPT_MAX), system: z.string().max(sdk.GUEST_GENERATE_SYSTEM_MAX).optional(),
  maxOutputTokens: z.number().int().positive().max(sdk.GUEST_GENERATE_OUTPUT_TOKENS_MAX).optional(),
});
const route = '/api/openchamber/nodes/:id/guests';
const accept = 'application/json';
const timeoutMs = 20000;
type Context = { host: NodesHost; node: string; key: string; req: Request; res: Response };
function json(raw: string): JsonValue {
  try { return JSON.parse(raw); }
  catch { throw new NodeError('node_unreachable', 'The machine sent an answer the hub cannot read'); }
}
async function installed({ host, node }: Context) {
  const answer = await host.request(node, { path: '/api/guests', headers: { accept }, timeoutMs });
  const raw = await readAnswerText(answer.body, 2 * sdk.GUEST_REQUEST_RESPONSE_MAX);
  if (answer.status !== 200) throw new NodeError('node_unreachable', `The machine answered its extension list with ${answer.status}`);
  const list = catalog.safeParse(json(raw));
  if (!list.success) throw new NodeError('node_unreachable', 'The machine sent an extension list the hub cannot read');
  return list.data.guests.flatMap(row => guest.safeParse(row).data ?? []);
}
async function send({ host, node, key, res }: Context, path: string, body: Buffer | null, timeout = timeoutMs) {
  const answer = await host.request(node, {
    path: `/api/guests/${key}/${path}`, method: body ? 'POST' : 'GET', body,
    headers: body ? { accept, 'content-type': accept } : { accept }, timeoutMs: timeout,
  });
  res.status(answer.status === 200 ? 200 : 502).json(json(await readAnswerText(answer.body, 2 * sdk.GUEST_REQUEST_RESPONSE_MAX)));
}
export const registerNodeGuestRoutes: typeof API.registerNodeGuestRoutes = (app, {
  getHost, express, blockedMessage, fail, isHubCaller,
}) => {
  const machine = (run: (ctx: Context) => Promise<void | Response>) => async (req: Request, res: Response) => {
    const host = getHost();
    if (!host) return res.status(403).json({ error: blockedMessage, code: 'enterprise_mode' });
    const params = target.safeParse(req.params).data;
    if (!params) return res.status(400).json({ error: 'Name a machine and an extension', code: 'invalid_request' });
    res.setHeader('Cache-Control', 'no-store');
    const node = params.id;
    try {
      if (await isHubCaller(req)) return res.status(403).json({
        error: 'A machine does not pass requests on to its own machines', code: 'hub_internal_only',
      });
      if (!await host.isKnown(node)) return res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      host.want(node);
      await run({ host, node, key: params.guestId ?? '', req, res });
    } catch (error) { fail(res, error instanceof Error ? error : new Error(String(error))); }
  };
  app.get(route, machine(async ctx => ctx.res.json({ guests: await installed(ctx) })));
  app.get(`${route}/chat-permissions`, machine(async ({ host, node, res }) => res.json(await host.extensionChatPermissions(node))));
  const action = `${route}/:guestId`;
  app.put(`${action}/chat-permission`, express.json({ limit: '1kb' }), machine(async ({ req, res, host, node, key }) => {
    const input = permission.safeParse(req.body).data;
    if (!input) return res.status(400).json({ error: 'invalid_permission' });
    const saved = await host.setExtensionChatPermission(node, key, input.allowed === null ? null : input);
    res.status(saved ? 200 : 404).json({ saved: Boolean(saved) });
  }));
  app.post(`${action}/file`, express.json({ limit: '8kb' }), machine(async ({ req, res, host, node, key }) => {
    const input = file.safeParse(req.body).data;
    if (!input) return res.status(400).json({ error: 'Name a file of the extension', code: 'invalid_request' });
    const { icon, logo, path } = input;
    const answer = await host.request(node, {
      path: `/api/guests/${key}/${path}${logo ? `?theme=${logo}` : ''}`, timeoutMs: icon ? 5000 : timeoutMs,
    });
    const bytes = await readAnswerBytes(answer.body, icon ? 65536 : logo ? sdk.GUEST_PROVIDER_LOGO_BYTES_MAX : 16777216);
    if (answer.status !== 200) return res.status(404).json({ error: 'The machine has no such file', code: 'not_found' });
    const mime = String(answer.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const binary = 'application/octet-stream';
    res.set({ 'X-OpenChamber-File-Type': /^[a-z0-9.+-]{1,64}\/[a-z0-9.+-]{1,64}$/.test(mime) ? mime : binary,
      'Content-Type': binary, 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox" }).status(200).send(bytes);
  }));
  app.post(`${action}/call`, express.json({ limit: '80kb' }), machine(async ctx => {
    const input = call.safeParse(ctx.req.body).data;
    if (!input) return ctx.res.status(400).json({ error: 'HOST_REJECTED', message: 'The hub does not pass this call on to a machine.' });
    const { locale } = ctx.req.query;
    const path = paths[input.call] + (sdk.isOpenChamberLocale(locale) ? `?locale=${locale}` : '');
    await send(ctx, path, 'payload' in input ? Buffer.from(JSON.stringify(input.payload)) : null);
  }));
  app.post(`${action}/start-session`, express.json({ limit: '128kb' }), machine(async ({ req, res, host, node, key }) => {
    const input = start.safeParse(req.body).data;
    if (input?.message.type !== 'start-session') return res.status(400).json({ error: 'HOST_REJECTED' });
    const grant = (await host.extensionChatPermissions(node))[key];
    if (!grant?.allowed) return res.status(403).json({ error: 'UNSUPPORTED' });
    try {
      const request = { nodeId: node, guestId: key, directory: input.directory, storageId: grant.storageId };
      res.json(await startMachineGuestSession(host, request, input.message.payload));
    } catch (error) {
      if (!(error instanceof NodeError)) throw error;
      res.status(400).json({ error: error.code, message: error.message });
    }
  }));
  app.post(`${action}/generate`, express.json({ limit: '512kb' }), machine(async ctx => {
    const { host, node, key, res } = ctx;
    const read = async () => (await host.extensionChatPermissions(node))[key];
    const before = await read();
    const item = before?.allowed && (await installed(ctx)).find(value => value.id === key);
    const after = item && await read();
    if (!item || !after || !after.allowed || before?.storageId !== after.storageId || item.storageId !== after.storageId) {
      return res.status(403).json({ error: 'UNSUPPORTED' });
    }
    const input = generate.safeParse(ctx.req.body).data;
    if (!input) return res.status(400).json({ error: 'HOST_REJECTED' });
    await send(ctx, 'generate', Buffer.from(JSON.stringify(input)), sdk.GUEST_GENERATE_TIMEOUT_MS);
  }));
};

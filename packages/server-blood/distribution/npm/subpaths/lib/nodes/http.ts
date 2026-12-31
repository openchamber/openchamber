import { z } from 'zod';
import { NODES_ROUTE } from '../../node-routes.js';
import { machineIcon } from '../node-self/machine-icon.js';
import { failureMessage, NodeError } from './errors.js';
import { registerNodeGuestRoutes } from './guests.js';
import { parseNodeKey } from './paths.js';
import { PREVIEW_HOSTNAME } from './preview-host.js';
import { NODE_ID } from './registry.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { NodesHost } from '../../../contracts/lib/nodes/host.js';
import type * as API from '../../../contracts/lib/nodes/http.js';
export { NODES_ROUTE };

const text = (max: number) => z.string().trim().min(1).max(max);
const id = z.string().regex(NODE_ID);
const directory = z.string().min(1).max(4096);
const port = z.number().int().min(1).max(65535);
const flag = z.boolean().optional();
const enroll = z.discriminatedUnion('method', [
  z.object({ method: z.literal('pairing'), link: text(16384) }),
  z.object({ method: z.literal('password'), url: text(2000), password: z.string().max(1000).nullish() })
    .transform(value => ({ ...value, password: value.password || null })),
  z.object({ method: z.literal('ssh'), destination: text(300), port, command: z.string().trim().max(300).nullish(), install: flag })
    .transform(value => ({ ...value, command: value.command || null, install: value.install ?? false })),
]);
const change = z.object({
  name: text(80).optional(), auto: flag, agents: flag, slots: z.number().int().min(1).max(64).optional(), icon: machineIcon.optional(),
});
const relink = z.object({ id: id.optional() });
const automatic = z.object({ directory, model: z.string().min(1).max(300).nullish() });
const confirmed = automatic.extend({ selected: z.object({ id: z.union([z.literal('local'), id]), directory }) });
const preview = z.object({ directory, port });
const statuses = new Map<string, number>();
for (const [status, codes] of [
  [400, 'invalid_link invalid_url invalid_destination invalid_command https_required own_server'],
  [401, 'wrong_password password_required'],
  [403, 'password_refused_here refused_by_policy relay_not_allowed pairing_refused'],
  [409, 'server_mismatch machine_key_changed needs_update hub_held_by_another_device'],
  [429, 'pairing_rate_limited'],
  [502, 'not_openchamber openchamber_missing enroll_failed ssh_failed'],
  [503, 'ssh_not_connected node_unreachable'],
] as const) for (const code of codes.split(' ')) statuses.set(code, status);
const invalid = (error: string) => ({ status: 400, error, code: 'invalid_request' });
const unknownMachine = { status: 404, error: 'There is no such machine', code: 'node_not_found' };
function reject(res: Response, { status, ...body }: typeof unknownMachine) { res.status(status).json(body); }
function fail(res: Response, error: Error) {
  if (error instanceof NodeError) return reject(res, { status: statuses.get(error.code) ?? 502, error: error.message, code: error.code });
  reject(res, { status: 500, error: failureMessage(error), code: 'nodes_failed' });
}

export const registerNodesRoutes: typeof API.registerNodesRoutes = (app, {
  express, getHost, blockedMessage, previews, domainPreviews, isHubCaller, isHubComputer, localName,
  setSlots, setIcon, chooseAuto, localActivity, renewAccountNode,
}) => {
  const route = (run: (host: NodesHost, req: Request, res: Response) => Promise<void | Response>) => async (req: Request, res: Response) => {
    const host = getHost();
    if (!host) return reject(res, { status: 403, error: blockedMessage, code: 'enterprise_mode' });
    res.setHeader('Cache-Control', 'no-store');
    try { await run(host, req, res); }
    catch (error) { fail(res, error instanceof Error ? error : new Error(String(error))); }
  };
  const small = express.json({ limit: '8kb' });
  const machine = `${NODES_ROUTE}/:id`;
  registerNodeGuestRoutes(app, { express, getHost, blockedMessage, isHubCaller, fail });
  app.get(NODES_ROUTE, route(async (host, req, res) => {
    const nodes = await (req.query.reported === '1' ? host.list(true) : host.list());
    res.json({ nodes, localActivity: await localActivity?.() });
  }));
  app.post(NODES_ROUTE, express.json({ limit: '64kb' }), route(async (host, req, res) => {
    const input = enroll.safeParse(req.body).data;
    if (!input) return reject(res, invalid('Name a pairing link, an address, or an SSH destination'));
    const result = await host.add(input);
    res.status(result.updated ? 200 : 201).json(result);
  }));
  app.post(`${NODES_ROUTE}/link`, small, route(async (host, req, res) => {
    const input = relink.safeParse(req.body ?? {}).data;
    if (!input) return reject(res, invalid('Name a machine'));
    res.json({ node: await host.link(input.id ?? null) });
  }));
  app.post(`${NODES_ROUTE}/preview-listeners`, small, route(async (host, req, res) => {
    const here = await isHubComputer(req);
    if (!here && (!domainPreviews || await isHubCaller(req))) return res.status(403).json({
      error: "A machine's dev server opens in a browser tab only on the computer this OpenChamber runs on",
      code: 'preview_not_local', hub: localName(),
    });
    const input = preview.safeParse(req.body).data;
    const node = input && parseNodeKey(input.directory)?.nodeId;
    if (!input || node === undefined) return reject(res, invalid('Name a folder of a machine and a port'));
    if (!await host.isKnown(node)) return reject(res, unknownMachine);
    const reach = host.reachOf(node);
    if (reach && reach !== 'online' && reach !== 'checking') {
      return reject(res, { status: 503, error: 'The machine cannot be reached right now', code: 'node_unreachable' });
    }
    if (here) return res.json({ url: `http://${PREVIEW_HOSTNAME}:${await previews.open(node, input.port)}` });
    const launchUrl = await domainPreviews?.open(node, input.port, req.hostname);
    if (launchUrl) return res.json({ launchUrl });
    res.status(403).json({ code: 'preview_not_local', hub: localName() });
  }));
  app.post(`${NODES_ROUTE}/auto`, small, route(async (_, req, res) => {
    const input = automatic.safeParse(req.body).data;
    if (!input) return reject(res, invalid('Name the project folder'));
    res.json(await chooseAuto(input.directory, input.model ?? null));
  }));
  app.post(`${NODES_ROUTE}/auto/confirm`, express.json({ limit: '16kb' }), route(async (_, req, res) => {
    const input = confirmed.safeParse(req.body).data;
    if (!input) return reject(res, invalid('Name the project and selected machine folder'));
    res.json(await chooseAuto(input.directory, input.model ?? null, input.selected));
  }));
  app.patch(machine, small, route(async (host, req, res) => {
    const node = id.safeParse(req.params.id).data;
    const input = change.safeParse(req.body).data;
    if (!node || !input) return reject(res, invalid('Name a machine and what changes'));
    const { icon, name, auto, agents, slots } = input;
    let changed = false;
    const known = async (save: () => Promise<void>) => {
      if (!await host.isKnown(node)) return;
      await save();
      changed = true;
    };
    if (icon !== undefined) await known(() => setIcon(node, icon));
    if (name !== undefined) changed = Boolean(await host.rename(node, name));
    if (auto !== undefined) changed = Boolean(await host.setAuto(node, auto));
    if (agents !== undefined) changed = Boolean(await host.setAgents(node, agents));
    if (slots !== undefined) await known(async () => { await setSlots?.(node, slots); });
    if (!changed) return reject(res, unknownMachine);
    res.json({ ok: true });
  }));
  app.post(`${machine}/retry`, route(async (host, req, res) => {
    const target = id.safeParse(req.params.id).data;
    let node = target ? await host.retry(target) : null;
    if (target && (!node || node.reach === 'refused')) node = await host.link(target) ?? node;
    if (!node) return reject(res, unknownMachine);
    const expired = node.source === 'account' && node.reach === 'refused' && node.errorCode === 'node_refused';
    res.json({ node: expired && await renewAccountNode?.(node.id, node.serverId) || node });
  }));
  app.delete(machine, route(async (host, req, res) => {
    const node = id.safeParse(req.params.id).data;
    const result = node && await host.remove(node, { pendingOnly: req.query.pending === '1' });
    if (!result) return reject(res, unknownMachine);
    res.json(result);
  }));
};

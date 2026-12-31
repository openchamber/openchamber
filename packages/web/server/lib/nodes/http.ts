import { z } from 'zod';
import type { activityOf } from '../node-self/resources.js';
import { machineIcon, type MachineIcon } from '../node-self/machine-icon.js';

import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';
import { NodeError, failureMessage } from './errors.js';
import { registerNodeGuestRoutes } from './guests.js';
import type { NodesHost } from './host.js';
import { parseNodeKey } from './paths.js';
import { PREVIEW_HOSTNAME } from './preview-host.js';
import type { PreviewListeners } from './preview-listeners.js';
import type { createDomainPreviews } from './preview-domain.js';
import { NODE_ID } from './registry.js';

export const NODES_ROUTE = '/api/openchamber/nodes';

const addSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('pairing'), link: z.string().trim().min(1).max(16_384) }),
  z.object({ method: z.literal('password'), url: z.string().trim().min(1).max(2_000), password: z.string().max(1_000).nullable().optional() }),
  z.object({ method: z.literal('ssh'), destination: z.string().trim().min(1).max(300), port: z.number().int().min(1).max(65_535), command: z.string().trim().max(300).nullable().optional(), install: z.boolean().optional() }),
]);

const patchSchema = z.object({ name: z.string().trim().min(1).max(80).optional(), auto: z.boolean().optional(), agents: z.boolean().optional(), showInSidebar: z.boolean().optional(), slots: z.number().int().min(1).max(64).optional(), icon: machineIcon.optional() });

const linkSchema = z.object({ id: z.string().regex(NODE_ID).optional() });

const autoSchema = z.object({ directory: z.string().min(1).max(4_096), model: z.string().min(1).max(300).nullable().optional() });
const confirmSchema = autoSchema.extend({
  selected: z.object({ id: z.union([z.literal('local'), z.string().regex(NODE_ID)]), directory: z.string().min(1).max(4_096) }),
});

const previewSchema = z.object({ directory: z.string().min(1).max(4_096), port: z.number().int().min(1).max(65_535) });

const STATUS_OF = new Map(Object.entries({
  invalid_link: 400,
  invalid_url: 400,
  invalid_destination: 400,
  invalid_command: 400,
  https_required: 400,
  own_server: 400,
  wrong_password: 401,
  password_required: 401,
  password_refused_here: 403,
  refused_by_policy: 403,
  relay_not_allowed: 403,
  pairing_refused: 403,
  pairing_rate_limited: 429,
  server_mismatch: 409,
  machine_key_changed: 409,
  needs_update: 409,
  ssh_not_connected: 503,
  hub_held_by_another_device: 409,
  not_openchamber: 502,
  openchamber_missing: 502,
  enroll_failed: 502,
  ssh_failed: 502,
  node_unreachable: 503,
}));

const fail = (res: Response, error: Error) => {
  if (error instanceof NodeError) {
    res.status(STATUS_OF.get(error.code) ?? 502).json({ error: error.message, code: error.code });
    return;
  }
  res.status(500).json({ error: failureMessage(error), code: 'nodes_failed' });
};

interface AutoChoice {
  target: { kind: 'local' } | { kind: 'node'; nodeId: string; name: string } | null;
  directory?: string | null;
  passed: { name: string; reason: string }[];
}

export function registerNodesRoutes(app: Application, { express, getHost, blockedMessage, previews, domainPreviews, isHubCaller, setIcon, chooseAuto, localActivity, isHubComputer, localName, renewAccountNode }: {
  setIcon: (nodeId: string, icon: MachineIcon) => Promise<void>;
  express: ExpressFactory;
  localName: () => string;
  getHost: () => NodesHost | null;
  blockedMessage: string;
  previews: PreviewListeners;
  domainPreviews: ReturnType<typeof createDomainPreviews>;
  isHubCaller: (req: Request) => Promise<boolean>;
  localActivity?: () => Promise<ReturnType<typeof activityOf>>;
  chooseAuto: (directory: string, model: string | null, selected?: z.infer<typeof confirmSchema>['selected']) => Promise<AutoChoice>;
  isHubComputer: (req: Request) => Promise<boolean>;
  renewAccountNode?: ((id: string, serverId: string) => ReturnType<NodesHost['retry']>) | undefined;
}) {
  const withHost = (res: Response, work: (host: NodesHost) => Promise<void>) => {
    const host = getHost();
    if (!host) {
      res.status(403).json({ error: blockedMessage, code: 'enterprise_mode' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    void work(host).catch((error) => fail(res, error instanceof Error ? error : new Error(String(error))));
  };

  registerNodeGuestRoutes(app, { express, getHost, blockedMessage, isHubCaller, fail });

  const nodeIdOf = (value: string | undefined) => (value && NODE_ID.test(value) ? value : null);

  app.get(NODES_ROUTE, (req, res) => withHost(res, async (host) => {
    res.json({ nodes: await host.list(req.query.reported === '1'), localActivity: await localActivity?.() });
  }));

  app.post(NODES_ROUTE, express.json({ limit: '64kb' }), (req, res) => withHost(res, async (host) => {
    const parsed = addSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name a pairing link, an address, or an SSH destination', code: 'invalid_request' });
      return;
    }
    const request = parsed.data;
    const result = await host.add(request.method === 'password'
      ? { method: 'password', url: request.url, password: request.password || null }
      : request.method === 'ssh'
        ? { method: 'ssh', destination: request.destination, port: request.port, command: request.command || null, install: request.install === true }
        : request);
    res.status(result.updated ? 200 : 201).json(result);
  }));

  app.post(`${NODES_ROUTE}/link`, express.json({ limit: '8kb' }), (req, res) => withHost(res, async (host) => {
    const parsed = linkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Name a machine', code: 'invalid_request' });
      return;
    }
    res.json({ node: await host.link(parsed.data.id ?? null) });
  }));

  app.post(`${NODES_ROUTE}/preview-listeners`, express.json({ limit: '8kb' }), (req, res) => withHost(res, async (host) => {
    const local = await isHubComputer(req);
    if (!local && (!domainPreviews || await isHubCaller(req))) {
      res.status(403).json({ error: 'A machine\'s dev server opens in a browser tab only on the computer this OpenChamber runs on', code: 'preview_not_local', hub: localName() });
      return;
    }
    const parsed = previewSchema.safeParse(req.body);
    const nodeId = parsed.success ? parseNodeKey(parsed.data.directory)?.nodeId ?? null : null;
    if (!parsed.success || nodeId === null) {
      res.status(400).json({ error: 'Name a folder of a machine and a port', code: 'invalid_request' });
      return;
    }
    if (!await host.isKnown(nodeId)) {
      res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      return;
    }
    const reach = host.reachOf(nodeId);
    if (reach !== null && reach !== 'online' && reach !== 'checking') {
      res.status(503).json({ error: 'The machine cannot be reached right now', code: 'node_unreachable' });
      return;
    }
    if (!local) {
      const launchUrl = await domainPreviews.open(nodeId, parsed.data.port, req.hostname);
      if (!launchUrl) {
        res.status(403).json({ code: 'preview_not_local', hub: localName() });
        return;
      }
      res.json({ launchUrl });
      return;
    }
    const localPort = await previews.open(nodeId, parsed.data.port);
    res.json({ url: `http://${PREVIEW_HOSTNAME}:${localPort}` });
  }));

  app.post(`${NODES_ROUTE}/auto`, express.json({ limit: '8kb' }), (req, res) => withHost(res, async () => {
    const parsed = autoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the project folder', code: 'invalid_request' });
      return;
    }
    res.json(await chooseAuto(parsed.data.directory, parsed.data.model ?? null));
  }));

  app.post(`${NODES_ROUTE}/auto/confirm`, express.json({ limit: '16kb' }), (req, res) => withHost(res, async () => {
    const parsed = confirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the project and selected machine folder', code: 'invalid_request' });
      return;
    }
    const { directory, model, selected } = parsed.data;
    res.json(await chooseAuto(directory, model ?? null, selected));
  }));

  app.patch(`${NODES_ROUTE}/:id`, express.json({ limit: '8kb' }), (req, res) => withHost(res, async (host) => {
    const nodeId = nodeIdOf(req.params.id);
    const parsed = patchSchema.safeParse(req.body);
    if (!nodeId || !parsed.success) {
      res.status(400).json({ error: 'Name a machine and what changes', code: 'invalid_request' });
      return;
    }
    let changed = null;
    if (parsed.data.icon !== undefined && await host.isKnown(nodeId)) {
      await setIcon(nodeId, parsed.data.icon);
      changed = true;
    }
    if (parsed.data.name !== undefined) changed = await host.rename(nodeId, parsed.data.name);
    if (parsed.data.auto !== undefined) changed = await host.setAuto(nodeId, parsed.data.auto);
    if (parsed.data.agents !== undefined) changed = await host.setAgents(nodeId, parsed.data.agents);
    if (parsed.data.showInSidebar !== undefined) changed = await host.setShowInSidebar(nodeId, parsed.data.showInSidebar);
    if (parsed.data.slots !== undefined && await host.isKnown(nodeId)) {
      changed = true;
    }
    if (!changed) {
      res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      return;
    }
    res.json({ ok: true });
  }));

  app.post(`${NODES_ROUTE}/:id/retry`, (req, res) => withHost(res, async (host) => {
    const nodeId = nodeIdOf(req.params.id);
    const probed = nodeId ? await host.retry(nodeId) : null;
    const node = nodeId && (!probed || probed.reach === 'refused') ? await host.link(nodeId) ?? probed : probed;
    if (!node) {
      res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      return;
    }
    const renewed = node.source === 'account' && node.reach === 'refused' && node.errorCode === 'node_refused'
      ? await renewAccountNode?.(node.id, node.serverId)
      : null;
    res.json({ node: renewed ?? node });
  }));

  app.delete(`${NODES_ROUTE}/:id`, (req, res) => withHost(res, async (host) => {
    const nodeId = nodeIdOf(req.params.id);
    const result = nodeId ? await host.remove(nodeId, { pendingOnly: req.query.pending === '1' }) : null;
    if (!result) {
      res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      return;
    }
    res.json(result);
  }));
}

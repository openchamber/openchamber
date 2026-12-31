import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { NODE_SELF_ROUTE } from '../../node-routes.js';
import { buildDispatchResultMessage } from '../dispatch-results/message.js';
import { canonicalDirectoryPath } from '../fs/canonical-path.js';
import { AGENTS_OFF, NODE_AGENT_ROUTE } from '../nodes/agent-actions.js';
import { OPENCHAMBER_USER_ACTIONS } from '../openchamber-control/actions.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { turnFieldsSchema } from '../workflows/machine-agents.js';
import { machineIcon } from './machine-icon.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { OutboxEntry } from '../../../contracts/lib/node-self/outbox.js';
import type * as API from '../../../contracts/lib/node-self/routes.js';
export type { HubCaller, ReadAgentsOff } from '../../../contracts/lib/node-self/routes.js';
export { NODE_SELF_ROUTE };

const control = '/api/openchamber/control';
const receipt = z.object({ ids: z.array(z.string().min(1).max(200)).max(1000) });
const slots = z.object({ total: z.number().int().min(1).max(64) });
const look = z.object({ icon: machineIcon });
const cursor = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/).optional();
const named = z.object({ action: z.string() });
const invalid = (error: string) => ({ error, code: 'invalid_request' });
const messageOf = <Failure,>(error: Failure) => error instanceof Error ? error.message : '';

const isPersonal = ({ body }: Pick<Request, 'body'>) => {
  const action = named.safeParse(body).data?.action;
  return action !== undefined && action !== 'lead.handover' && OPENCHAMBER_USER_ACTIONS.includes(action);
};
export const registerHubAgentGate: typeof API.registerHubAgentGate = (app, agentsOff, parser) => {
  const parse = parser.json({ limit: '1mb' });
  app.use([NODE_AGENT_ROUTE, control], async (req: Request, res, next) => {
    let off: boolean | undefined;
    try { off = await agentsOff(req); } catch (error) { return next(error); }
    if (!off) return next();
    if (req.method !== 'POST' || req.baseUrl.toLowerCase() !== control || req.path !== '/') return res.status(403).json(AGENTS_OFF);
    return parse(req, res, error => {
      if (error || isPersonal(req)) next(error);
      else res.status(403).json(AGENTS_OFF);
    });
  });
};

function withheld(entry: OutboxEntry): OutboxEntry[] {
  const { metadata, recipient } = entry;
  if (recipient.kind === 'session') {
    const { sessionID: sessionId, title = '', chosenByAuto } = metadata;
    const notice = buildDispatchResultMessage({
      sessionId, title, chosenByAuto, status: 'failed', outcome: { state: 'error', text: '', errorMessage: AGENTS_OFF.error },
      body: `${AGENTS_OFF.error} The session keeps running on that machine, but its answers no longer come back to you.`,
    });
    return [{ ...entry, ...notice, final: true }];
  }
  const fields = turnFieldsSchema.safeParse(metadata.outcome).data;
  if (!fields) return [];
  const { turn, requestId } = fields;
  return [{ ...entry, text: '', metadata: { ...metadata, state: 'error', outcome: { turn, requestId, errorMessage: AGENTS_OFF.error, usage: null } } }];
}

export const registerNodeSelfRoutes: typeof API.registerNodeSelfRoutes = (app, {
  readStatus, readProjects, readSidebar, chatsRoots = () => [], isActiveClientToken, hubOf, agentsOff, outbox, writeSlotSetting, writeIcon,
}) => {
  const own = (fallback: string, run: (req: Request, res: Response) => Promise<Response>) => async (req: Request, res: Response) => {
    const token = getBearerTokenFromRequest(req);
    if (token && !await isActiveClientToken(token, req)) return res.status(401).json({ error: 'This token is not valid here', code: 'token_refused' });
    res.setHeader('Cache-Control', 'no-store');
    try { await run(req, res); } catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : fallback }); }
  };
  const hub = (run: (req: Request, res: Response, caller: API.HubCaller) => Promise<void | Response>) => async (req: Request, res: Response) => {
    try {
      const caller = await hubOf(req);
      res.setHeader('Cache-Control', 'no-store');
      if (caller) await run(req, res, caller);
      else res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
    } catch (error) { res.status(500).json({ error: messageOf(error) || 'The request could not be answered' }); }
  };
  const small = express.json({ limit: '4kb' });
  app.get(`${NODE_SELF_ROUTE}/status`, own('The status could not be read', async (req, res) => res.json(await readStatus(req.query.confirm === '1'))));
  app.get(`${NODE_SELF_ROUTE}/projects`, own('The projects could not be read', async (_, res) => {
    const [projects, sidebar] = await Promise.all([readProjects(), readSidebar()]);
    const roots = chatsRoots();
    const real = await Promise.all(roots.map(root => canonicalDirectoryPath(root, fs, path).catch(() => root)));
    return res.json({ projects, sidebar, chatsRoots: [...new Set([...roots, ...real])] });
  }));
  app.get(`${NODE_SELF_ROUTE}/outbox`, hub(async (req, res, caller) => {
    const after = cursor.safeParse(req.query.after);
    if (!after.success) return res.status(400).json(invalid('The outbox cursor is invalid'));
    const { entries, next } = await outbox.page(caller.hub, after.data ?? null);
    res.json({ entries: await agentsOff(req) === false ? entries : entries.flatMap(withheld), next });
  }));
  app.post(`${NODE_SELF_ROUTE}/outbox/ack`, express.json({ limit: '128kb' }), hub(async (req, res, caller) => {
    const input = receipt.safeParse(req.body).data;
    if (!input) return res.status(400).json(invalid('Name the results to acknowledge'));
    res.json({ acknowledged: await outbox.ack(caller.hub, input.ids) });
  }));
  app.put(`${NODE_SELF_ROUTE}/icon`, small, hub(async (req, res) => {
    const input = look.safeParse(req.body).data;
    if (!input) return res.status(400).json(invalid('Unknown machine icon'));
    await writeIcon(input.icon);
    res.json({ icon: input.icon });
  }));
  app.put(`${NODE_SELF_ROUTE}/slots`, small, hub(async (req, res) => {
    const input = slots.safeParse(req.body).data;
    if (!input) return res.status(400).json(invalid('Slots are a whole number from 1 to 64'));
    await writeSlotSetting?.(input.total);
    res.json({ slots: (await readStatus()).slots });
  }));
};

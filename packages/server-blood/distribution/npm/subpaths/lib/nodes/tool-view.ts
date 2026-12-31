import { randomUUID } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { hubServerIdOfRequest, isOwnOriginClient } from '../upstreams/own-origin.js';
import type * as API from '../../../contracts/lib/nodes/tool-view.js';
import type { SseWriter } from '../../../contracts/lib/notifications/contracts.js';

type View = { sessionId: string; hub: string };
type Plan = { client: SseWriter; projectId: string; planId: string; until: number };
const clients = new WeakMap<object, View>();
const plans = new Map<string, Plan>();
const event = z.object({ type: z.string(), properties: z.unknown() });
const plan = z.object({ projectId: z.string().min(1), planId: z.string().min(1), title: z.string(),
  directory: z.string(), sessionId: z.string() });
const request = z.object({ grant: z.string().uuid() });
const accept = binding<(view: View | undefined, payload: z.infer<typeof event> | undefined,
  blocked: typeof areRemoteMachinesBlocked) => boolean>('spaces.toolViewEvent');
const take = binding<(issued: typeof plans, views: typeof clients, key: string, hub: string | null, id: string,
  now: number, blocked: typeof areRemoteMachinesBlocked) => Plan | null>('spaces.toolViewTake');
function discard(client: SseWriter, now = -Infinity) {
  for (const [key, grant] of plans) if (grant.client === client || grant.until <= now) plans.delete(key);
}
export const registerToolView: typeof API.registerToolView = (client, sessionId, hub) => {
  clients.set(client, { sessionId, hub });
  return () => { clients.delete(client); discard(client); };
};
export const acceptsToolViewEvent: typeof API.acceptsToolViewEvent = (client, payload) =>
  !isOwnOriginClient(client) || accept(clients.get(client), event.safeParse(payload).data, areRemoteMachinesBlocked);
export const grantViewedPlan: typeof API.grantViewedPlan = (client, payload) => {
  if (!clients.has(client)) return null;
  const parsed = event.safeParse(payload).data;
  if (parsed?.type !== 'openchamber:plan-open-request') return null;
  const data = plan.safeParse(parsed.properties).data;
  if (!data) return null;
  const now = Date.now();
  discard(client, now);
  const grant = randomUUID();
  plans.set(grant, { client, projectId: data.projectId, planId: data.planId, until: now + 60000 });
  return { type: parsed.type, properties: { ...data, grant } };
};
export const registerViewedPlanRoute: typeof API.registerViewedPlanRoute = (app, read) => {
  app.post('/api/openchamber/sessions/:sessionId/tool-plan', express.json({ limit: '1kb' }), async (req, res) => {
    const key = request.safeParse(req.body).data?.grant;
    const value = key && take(plans, clients, key, hubServerIdOfRequest(req), req.params.sessionId ?? '', Date.now(), areRemoteMachinesBlocked);
    if (!value) return res.status(403).json({ error: 'This session has no grant for that plan.' });
    const result = await read(value.projectId, value.planId);
    if (!result) return res.status(404).json({ error: 'Plan not found.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ raw: result.raw });
  });
};

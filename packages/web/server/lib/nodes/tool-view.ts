import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { hubServerIdOfRequest, isOwnOriginClient } from '../upstreams/own-origin.js';
import type { SseWriter } from '../notifications/contracts.js';
import type { BrowserEventClient } from '../browser-control/preferred-client.js';
import type { Application } from '../shared/http-contracts.js';

const envelope = z.object({ type: z.string(), properties: z.unknown() });
const session = z.object({ sessionId: z.string() });
const sessionID = z.object({ sessionID: z.string() });
const browser = z.object({ context: session });
const workflow = z.object({ run: z.object({ parentSessionId: z.string().nullable() }) });
const removed = z.object({ parentSessionId: z.string().nullable() });
const views = new WeakMap<object, { sessionId: string; hub: string }>();
const plans = new Map<string, { client: object; projectId: string; planId: string; until: number }>();
const plan = z.object({ projectId: z.string().min(1), planId: z.string().min(1), title: z.string(), directory: z.string(), sessionId: z.string() });

export const registerToolView = (client: SseWriter, sessionId: string, hub: string) => {
  views.set(client, { sessionId, hub });
  return () => {
    views.delete(client);
    for (const [id, grant] of plans) if (grant.client === client) plans.delete(id);
  };
};

export const grantViewedPlan = <Payload>(client: SseWriter, payload: Payload) => {
  if (!views.has(client)) return null;
  const event = envelope.safeParse(payload).data;
  if (event?.type !== 'openchamber:plan-open-request') return null;
  const properties = plan.safeParse(event.properties).data;
  if (!properties) return null;
  const now = Date.now();
  for (const [id, grant] of plans) if (grant.until <= now || grant.client === client) plans.delete(id);
  const grant = randomUUID();
  plans.set(grant, { client, projectId: properties.projectId, planId: properties.planId, until: now + 60_000 });
  return { type: event.type, properties: { ...properties, grant } };
};

const takeViewedPlan = (key: string, hub: string | null, sessionId: string) => {
  const grant = plans.get(key);
  const view = grant && views.get(grant.client);
  if (!grant || !view || view.sessionId !== sessionId || view.hub !== hub || grant.until <= Date.now() || areRemoteMachinesBlocked()) return null;
  plans.delete(key);
  return { projectId: grant.projectId, planId: grant.planId };
};

export const registerViewedPlanRoute = (app: Application, read: (projectId: string, planId: string) => Promise<{ raw: string } | null>) => {
  app.post('/api/openchamber/sessions/:sessionId/tool-plan', express.json({ limit: '1kb' }), async (req, res) => {
    const key = z.object({ grant: z.string().uuid() }).safeParse(req.body).data?.grant;
    const plan = key && takeViewedPlan(key, hubServerIdOfRequest(req), req.params.sessionId ?? '');
    if (!plan) return res.status(403).json({ error: 'This session has no grant for that plan.' });
    const content = await read(plan.projectId, plan.planId);
    if (!content) return res.status(404).json({ error: 'Plan not found.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ raw: content.raw });
  });
};

const toolSession = ({ type, properties }: z.infer<typeof envelope>): string | null | undefined => {
  switch (type) {
    case 'openchamber:browser-control-request': return browser.safeParse(properties).data?.context.sessionId ?? null;
    case 'openchamber:file-open-request':
    case 'openchamber:plan-open-request': return session.safeParse(properties).data?.sessionId ?? null;
    case 'openchamber:page-waiting':
    case 'openchamber:page-settled':
    case 'openchamber:render-later.updated': return sessionID.safeParse(properties).data?.sessionID ?? null;
    case 'openchamber:workflow-run': return workflow.safeParse(properties).data?.run.parentSessionId ?? null;
    case 'openchamber:workflow-run-removed': return removed.safeParse(properties).data?.parentSessionId ?? null;
    default: return undefined;
  }
};

export const acceptsToolViewEvent = <Payload>(client: SseWriter | BrowserEventClient, payload: Payload): boolean => {
  if (!isOwnOriginClient(client)) return true;
  const view = views.get(client);
  const event = envelope.safeParse(payload).data;
  if (!event) return !view;
  const owner = toolSession(event);
  if (!view) return owner === undefined;
  if (areRemoteMachinesBlocked()) return false;
  return owner === view.sessionId || event.type === 'openchamber:heartbeat' || event.type === 'openchamber:event-stream-ready';
};

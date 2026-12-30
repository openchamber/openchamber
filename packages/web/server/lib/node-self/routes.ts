import fs from 'node:fs';
import path from 'node:path';

import express from 'express';
import { z } from 'zod';

import type { Application, ExpressFactory, NextFunction, Request, Response } from '../shared/http-contracts.js';
import { buildDispatchResultMessage } from '../dispatch-results/message.js';
import { AGENTS_OFF, NODE_AGENT_ROUTE } from '../nodes/agent-actions.js';
import { OPENCHAMBER_USER_ACTIONS } from '../openchamber-control/actions.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import { turnFieldsSchema } from '../workflows/machine-agents.js';
import type { DispatchOutboxStore, OutboxEntry } from './outbox.js';
import type { NodeStatus } from './status.js';
import { machineIcon, type MachineIcon } from './machine-icon.js';
import type { NodeProject } from './projects.js';
import type { NodeSidebar } from './sidebar.js';
import { canonicalDirectoryPath } from '../fs/canonical-path.js';

export const NODE_SELF_ROUTE = '/api/openchamber/node';

export interface HubCaller {
  hub: string;
  hubLabel: string;
}

const ackSchema = z.object({ ids: z.array(z.string().min(1).max(200)).max(1_000) });
const slotsSchema = z.object({ total: z.number().int().min(1).max(64) });

const CONTROL_ROUTE = '/api/openchamber/control';
const HUB_AGENT_ROUTES = [NODE_AGENT_ROUTE, CONTROL_ROUTE];
const userLeadAction = z.object({ action: z.string() });

export type ReadAgentsOff = (req: Request) => Promise<boolean | undefined>;

export function registerHubAgentGate(app: Application, agentsOff: ReadAgentsOff, parser: Pick<ExpressFactory, 'json'>) {
  const parseControl = parser.json({ limit: '1mb' });
  app.use(HUB_AGENT_ROUTES, (req: Request, res: Response, next: NextFunction) => {
    agentsOff(req).then((off) => {
      if (!off) return next();
      if (req.method !== 'POST' || req.baseUrl.toLowerCase() !== CONTROL_ROUTE || req.path !== '/') {
        return res.status(403).json(AGENTS_OFF);
      }
      const afterParse: NextFunction = (error) => {
        if (error) return next(error);
        const action = userLeadAction.safeParse(req.body).data?.action;
        if (action && action !== 'lead.handover' && OPENCHAMBER_USER_ACTIONS.includes(action)) return next();
        return res.status(403).json(AGENTS_OFF);
      };
      return parseControl(req, res, afterParse);
    }, next);
  });
}

const REFUSED_SESSION_NOTICE = `${AGENTS_OFF.error} The session keeps running on that machine, but its answers no longer come back to you.`;

const refusedResult = (entry: OutboxEntry): OutboxEntry[] => {
  if (entry.recipient.kind === 'session') {
    const { sessionID, title, chosenByAuto } = entry.metadata;
    const notice = buildDispatchResultMessage({
      sessionId: sessionID,
      title: title ?? '',
      outcome: { state: 'error', text: '', errorMessage: AGENTS_OFF.error },
      body: REFUSED_SESSION_NOTICE,
      status: 'failed',
      chosenByAuto,
    });
    return [{ ...entry, text: notice.text, description: notice.description, metadata: notice.metadata, final: true }];
  }
  const fields = turnFieldsSchema.safeParse(entry.metadata.outcome).data;
  if (!fields) return [];
  const outcome = { turn: fields.turn, requestId: fields.requestId, errorMessage: AGENTS_OFF.error, usage: null };
  return [{ ...entry, text: '', metadata: { ...entry.metadata, state: 'error', outcome } }];
};

export function registerNodeSelfRoutes(app: Application, { readStatus, readProjects, readSidebar, chatsRoots = () => [], isActiveClientToken, hubOf, agentsOff, outbox, writeSlotSetting, writeIcon }: {
  writeIcon: (icon: MachineIcon) => Promise<void>;
  readStatus: () => Promise<NodeStatus>;
  readProjects: () => Promise<NodeProject[]>;
  readSidebar: () => Promise<NodeSidebar>;
  chatsRoots?: () => readonly string[];
  isActiveClientToken: (token: string, req: Request) => Promise<boolean>;
  hubOf: (req: Request) => Promise<HubCaller | null>;
  agentsOff: ReadAgentsOff;
  outbox: DispatchOutboxStore;
  writeSlotSetting: (total: number) => Promise<void>;
}) {
  const refusesBearer = async (req: Request, res: Response) => {
    const token = getBearerTokenFromRequest(req);
    if (!token || await isActiveClientToken(token, req)) return false;
    res.status(401).json({ error: 'This token is not valid here', code: 'token_refused' });
    return true;
  };

  const asHub = (req: Request, res: Response, work: (caller: HubCaller) => Promise<void>) => {
    void hubOf(req).then(async (caller) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!caller) {
        res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
        return;
      }
      await work(caller);
    }).catch((error: Error) => {
      res.status(500).json({ error: error.message || 'The request could not be answered' });
    });
  };

  app.get(`${NODE_SELF_ROUTE}/status`, async (req, res) => {
    if (await refusesBearer(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readStatus());
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'The status could not be read' });
    }
  });

  app.get(`${NODE_SELF_ROUTE}/projects`, async (req, res) => {
    if (await refusesBearer(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      const [projects, sidebar] = await Promise.all([readProjects(), readSidebar()]);
      const roots = chatsRoots();
      const canonical = await Promise.all(roots.map((root) => canonicalDirectoryPath(root, fs.promises, path).catch(() => root)));
      res.json({ projects, sidebar, chatsRoots: [...new Set([...roots, ...canonical])] });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'The projects could not be read' });
    }
  });

  app.get(`${NODE_SELF_ROUTE}/outbox`, (req, res) => asHub(req, res, async ({ hub }) => {
    const after = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/).optional().safeParse(req.query.after);
    if (!after.success) {
      res.status(400).json({ error: 'The outbox cursor is invalid', code: 'invalid_request' });
      return;
    }
    const { entries, next } = await outbox.page(hub, after.data ?? null);
    res.json({ entries: await agentsOff(req) === false ? entries : entries.flatMap(refusedResult), next });
  }));

  app.post(`${NODE_SELF_ROUTE}/outbox/ack`, express.json({ limit: '128kb' }), (req, res) => asHub(req, res, async ({ hub }) => {
    const parsed = ackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the results to acknowledge', code: 'invalid_request' });
      return;
    }
    res.json({ acknowledged: await outbox.ack(hub, parsed.data.ids) });
  }));

  app.put(`${NODE_SELF_ROUTE}/icon`, express.json({ limit: '4kb' }), (req, res) => asHub(req, res, async () => {
    const parsed = z.object({ icon: machineIcon }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Unknown machine icon', code: 'invalid_request' });
      return;
    }
    await writeIcon(parsed.data.icon);
    res.json({ icon: parsed.data.icon });
  }));

  app.put(`${NODE_SELF_ROUTE}/slots`, express.json({ limit: '4kb' }), (req, res) => asHub(req, res, async () => {
    const parsed = slotsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Slots are a whole number from 1 to 64', code: 'invalid_request' });
      return;
    }
    await writeSlotSetting(parsed.data.total);
    res.json({ slots: (await readStatus()).slots });
  }));
}

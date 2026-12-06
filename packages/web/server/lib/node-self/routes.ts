import express from 'express';
import { z } from 'zod';

import type { Application, Request, Response } from '../shared/http-contracts.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import type { DispatchOutboxStore } from './outbox.js';
import type { NodeStatus } from './status.js';
import type { NodeProject } from './projects.js';
import { controlErrorFields } from '../openchamber-control/error.js';

export const NODE_SELF_ROUTE = '/api/openchamber/node';

export interface HubCaller {
  hub: string;
  hubLabel: string;
}

const ackSchema = z.object({ ids: z.array(z.string().min(1).max(200)).max(1_000) });
const slotsSchema = z.object({ total: z.number().int().min(1).max(64) });
const slotClaimSchema = z.object({ sessionId: z.string().regex(/^ses_[A-Za-z0-9]{8,64}$/), release: z.boolean().optional() });

export function registerNodeSelfRoutes(app: Application, { readStatus, readProjects, isActiveClientToken, hubOf, outbox, writeSlotSetting, changeSlotClaim }: {
  readStatus: () => Promise<NodeStatus>;
  readProjects: () => Promise<NodeProject[]>;
  isActiveClientToken: (token: string, req: Request) => Promise<boolean>;
  hubOf: (req: Request) => Promise<HubCaller | null>;
  outbox: DispatchOutboxStore;
  writeSlotSetting: (total: number) => Promise<void>;
  changeSlotClaim: (owner: string, sessionId: string, release: boolean) => Promise<void>;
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
      res.json({ projects: await readProjects() });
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
    res.json(await outbox.page(hub, after.data ?? null));
  }));

  app.post(`${NODE_SELF_ROUTE}/outbox/ack`, express.json({ limit: '128kb' }), (req, res) => asHub(req, res, async ({ hub }) => {
    const parsed = ackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the results to acknowledge', code: 'invalid_request' });
      return;
    }
    res.json({ acknowledged: await outbox.ack(hub, parsed.data.ids) });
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
  app.post(`${NODE_SELF_ROUTE}/slot-claim`, express.json({ limit: '4kb' }), (req, res) => asHub(req, res, async ({ hub }) => {
    const parsed = slotClaimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the session that needs the slot', code: 'invalid_request' });
      return;
    }
    try {
      await changeSlotClaim(hub, parsed.data.sessionId, parsed.data.release === true);
      res.json({ ok: true });
    } catch (error) {
      if (controlErrorFields(error)?.code !== 'no_free_slot') throw error;
      res.status(409).json({ error: 'The machine has no free agent slot', code: 'no_free_slot' });
    }
  }));
}

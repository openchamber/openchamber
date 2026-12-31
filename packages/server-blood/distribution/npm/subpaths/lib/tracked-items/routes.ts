import express from 'express';
import { binding } from '../../native.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { isBoolean } from '../shared/guards.js';
import { parseTrackedItems } from './items.js';
import type { Request } from '../shared/http-contracts.js';
import type { registerTrackedItemsRoutes as Register } from '../../../contracts/lib/tracked-items/routes.js';

const body = binding<(raw: Request['body'], parse?: typeof parseTrackedItems) => {
  connectionId: string; visible?: unknown; items?: ReturnType<typeof parseTrackedItems>;
}>('tracked.request');
export const registerTrackedItemsRoutes: typeof Register = (app, { service }) => {
  const json = express.json({ limit: '128kb' });
  app.post('/api/tracked-items/interest', json, async (req, res) => {
    const { connectionId, items, visible } = body(req.body, parseTrackedItems);
    if (!connectionId || !items) return res.status(400).json({ error: 'connectionId and at most 300 items are required' });
    await service.ready();
    try { return res.json({ states: service.setInterest(connectionId, items, { visible: visible !== false }) }); }
    catch (error) {
      const fields = controlErrorFields(error);
      if (fields?.code !== 'unknown-connection') throw error;
      return res.status(409).json({ error: fields.message, code: fields.code });
    }
  });
  app.post('/api/tracked-items/presence', json, (req, res) => {
    const { connectionId, visible } = body(req.body);
    if (!connectionId || !isBoolean(visible)) return res.status(400).json({ error: 'connectionId and visible are required' });
    service.setPresence(connectionId, visible);
    return res.json({ ok: true });
  });
  app.post('/api/tracked-items/refresh', json, (req, res) => {
    const { items } = body(req.body, parseTrackedItems);
    if (!items) return res.status(400).json({ error: 'at most 300 items are required' });
    service.refresh([...items.values()]);
    return res.json({ ok: true });
  });
};

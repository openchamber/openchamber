import express from 'express';
import type { z } from 'zod';

import type { Application } from '../shared/http-contracts.js';
import type { InstalledGuest } from './catalog.js';
import { hasErrorCode } from './input-guards.js';
import { declaredInlineWidget, inlineWidgetActionRequestSchema, inlineWidgetContentRequestSchema, isInlineWidgetInstallation, readInlineWidgetContent, runInlineWidgetAction } from './inline-widgets.js';
import type { proxyGuestServiceRequest } from './service.js';
import { withRequesterLocale } from './service-transfer-routes.js';

const json16 = express.json({ limit: '16kb' });

type InlineWidgetRoutesOptions = {
  persistPath: string;
  loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
  panelIdleStopMs: number;
  callService?: typeof proxyGuestServiceRequest;
};

export const registerInlineWidgetRoutes = (app: Application, { persistPath, loadGuest, panelIdleStopMs, callService }: InlineWidgetRoutesOptions) => {
  const declaredBy = async (id: string | undefined, { name, args, installation }: z.infer<typeof inlineWidgetContentRequestSchema>) => {
    const guest = await loadGuest(id);
    return guest && isInlineWidgetInstallation(guest, installation) ? declaredInlineWidget(guest, name, args) : null;
  };

  app.post('/api/guests/:id/inline-widgets/content', json16, async (req, res) => {
    const parsed = inlineWidgetContentRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'BAD_REQUEST' });
    try {
      const declared = await declaredBy(req.params.id, parsed.data);
      if (!declared?.widget.content) return res.status(404).json({ error: 'NOT_FOUND' });
      const { name, args } = parsed.data;
      const widget = await readInlineWidgetContent(declared.guest, declared.widget.content.path, { name, args }, persistPath, panelIdleStopMs, withRequesterLocale(req, undefined), callService);
      if (!widget) return res.status(502).json({ error: 'WIDGET_FAILED' });
      res.json({ widget });
    } catch (error) {
      console.warn(`[inline-widgets] ${req.params.id}: reading a widget failed (${(hasErrorCode(error) ? error.code : undefined) ?? 'error'})`);
      res.status(502).json({ error: 'WIDGET_FAILED' });
    }
  });

  app.post('/api/guests/:id/inline-widgets/action', json16, async (req, res) => {
    const parsed = inlineWidgetActionRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'BAD_REQUEST' });
    try {
      const declared = await declaredBy(req.params.id, parsed.data);
      if (!declared) return res.status(404).json({ error: 'NOT_FOUND' });
      const done = await runInlineWidgetAction(declared.guest, parsed.data.path, parsed.data.body, persistPath, panelIdleStopMs, withRequesterLocale(req, undefined), callService);
      if (!done) return res.status(502).json({ error: 'ACTION_FAILED' });
      res.json({ ok: true });
    } catch (error) {
      console.warn(`[inline-widgets] ${req.params.id}: a widget action failed (${(hasErrorCode(error) ? error.code : undefined) ?? 'error'})`);
      res.status(502).json({ error: 'ACTION_FAILED' });
    }
  });
};

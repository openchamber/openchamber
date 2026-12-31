import express from 'express';
import { hasErrorCode } from './input-guards.js';
import {
  declaredInlineWidget, inlineWidgetActionRequestSchema, inlineWidgetContentRequestSchema,
  isInlineWidgetInstallation, readInlineWidgetContent, runInlineWidgetAction,
} from './inline-widgets.js';
import { withRequesterLocale } from './service-transfer-routes.js';
import type * as API from '../../../contracts/lib/guests/inline-widget-routes.js';

const parse = express.json({ limit: '16kb' });
export const registerInlineWidgetRoutes: typeof API.registerInlineWidgetRoutes = (app, options) => {
  const { loadGuest, persistPath, panelIdleStopMs, callService } = options;
  for (const operation of ['content', 'action'] as const) {
    app.post(`/api/guests/:id/inline-widgets/${operation}`, parse, async (req, res) => {
      const action = operation === 'action' ? inlineWidgetActionRequestSchema.safeParse(req.body) : undefined;
      const result = action ?? inlineWidgetContentRequestSchema.safeParse(req.body);
      if (!result.success) return res.status(400).json({ error: 'BAD_REQUEST' });
      const { name, args, installation } = result.data;
      const id = req.params.id;
      try {
        const guest = await loadGuest(id);
        const match = guest && isInlineWidgetInstallation(guest, installation) && declaredInlineWidget(guest, name, args);
        if (!match) return res.status(404).json({ error: 'NOT_FOUND' });
        const headers = withRequesterLocale(req, undefined);
        if (action?.success) {
          const ok = await runInlineWidgetAction(match.guest, action.data.path, action.data.body, persistPath, panelIdleStopMs, headers, callService);
          if (ok) return res.json({ ok: true });
        } else {
          if (!match.widget.content) return res.status(404).json({ error: 'NOT_FOUND' });
          const widget = await readInlineWidgetContent(match.guest, match.widget.content.path, { name, args }, persistPath, panelIdleStopMs, headers, callService);
          if (widget) return res.json({ widget });
        }
      } catch (error) {
        const subject = operation === 'content' ? 'reading a widget' : 'a widget action';
        console.warn(`[inline-widgets] ${id}: ${subject} failed (${(hasErrorCode(error) ? error.code : undefined) ?? 'error'})`);
      }
      return res.status(502).json({ error: operation === 'content' ? 'WIDGET_FAILED' : 'ACTION_FAILED' });
    });
  }
};

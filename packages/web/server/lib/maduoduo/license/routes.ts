import express from 'express';

import { z } from 'zod';

import type { Application, Response } from '../../shared/http-contracts.js';
import type { MaduoduoLicenseRuntime } from './index.js';

const importBodySchema = z.object({
  name: z.string().optional(),
  content: z.string().optional(),
  path: z.string().optional(),
}).loose();

const unavailable = (res: Response) => (
  res.status(404).json({ error: 'License management is unavailable' })
);

export const registerMaduoduoLicenseRoutes = (
  app: Application,
  { runtime }: { runtime: MaduoduoLicenseRuntime | null },
) => {
  app.get('/api/license/status', (_req, res) => {
    if (!runtime) return unavailable(res);
    res.json(runtime.describe());
  });

  app.get('/api/license/fingerprint', (_req, res) => {
    if (!runtime) return unavailable(res);
    try {
      res.json({ fingerprint: runtime.getFingerprint() });
    } catch (error) {
      const message = error instanceof Error && error.message.trim() ? error.message : 'Failed to get fingerprint';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/license/import', express.json({ limit: '4mb' }), (req, res) => {
    if (!runtime) return unavailable(res);
    try {
      const parsed = importBodySchema.safeParse(req.body);
      const body = parsed.success ? parsed.data : {};
      const content = body.content ?? '';
      const license = content
        ? runtime.importLicenseContent(content, body.name)
        : runtime.importLicense(body.path ?? '');
      res.json({ license });
    } catch (error) {
      const message = error instanceof Error && error.message.trim() ? error.message : 'Failed to import license';
      res.status(400).json({ error: message });
    }
  });
};

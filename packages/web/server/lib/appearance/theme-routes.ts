import express from 'express';
import { z } from 'zod';
import { ThemeImportStorageError, type NormalizedTheme } from './theme-runtime.js';
import { THEME_PACKAGE_MAX_BYTES, ThemePackageError } from './theme-package.js';
import { registerThemeCatalogRoutes } from './theme-catalog.js';
import { INERT_IMAGE_CSP } from './project-icon-routes.js';
import { isPlainObject } from '../shared/object-guards.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';
import { THEME_FONT_SLOTS } from './theme-assets.js';
import type { createThemeRuntime } from './theme-runtime.js';

const packageCommit = { mode: z.literal('inspect').optional(), digest: z.string().max(128).optional(), replace: z.string().max(256).optional(), revision: z.string().max(128).optional() };
const fromUrlBody = z.object({ url: z.string().max(2048), ...packageCommit });
const packageQuery = z.object(packageCommit);

interface PackageErrorBody {
  error: string;
  name?: string;
}

export type ThemeRoutesRuntime = Pick<ReturnType<typeof createThemeRuntime>, 'readCustomThemesFromDisk' | 'readThemeBackgroundImage' | 'readThemeFont' | 'installThemePackage' | 'inspectThemePackage' | 'downloadThemePackage' | 'exportThemePackage' | 'saveImportedTheme' | 'deleteImportedTheme'>;

export const registerThemeRoutes = (app: Application, themes: ThemeRoutesRuntime) => {
  app.get('/api/config/themes', async (_req, res) => {
    try {
      const customThemes = await themes.readCustomThemesFromDisk();
      res.json({ themes: customThemes });
    } catch (error) {
      console.error('Failed to load custom themes:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load custom themes' });
    }
  });

  app.post('/api/config/themes', async (req, res) => {
    try {
      const theme = await themes.saveImportedTheme(isPlainObject(req.body) ? req.body.theme : undefined);
      res.status(201).json({ theme });
    } catch (error) {
      if (error instanceof ThemeImportStorageError) {
        res.status(error.status).json({ error: error.code });
        return;
      }
      console.error('[themes] Failed to save imported theme');
      res.status(500).json({ error: 'save' });
    }
  });

  registerThemeCatalogRoutes(app);

  const sendPackageError = (res: Response, error: ThemePackageError | null) => {
    if (error) {
      const body: PackageErrorBody = { error: error.code };
      if (error.themeName) body.name = error.themeName;
      res.status(error.status).json(body);
      return;
    }
    console.error('[themes] Failed to install a theme package');
    res.status(500).json({ error: 'save' });
  };
  const installed = (res: Response, theme: NormalizedTheme | null) => {
    if (!theme) {
      res.status(500).json({ error: 'save' });
      return;
    }
    res.status(201).json({ theme });
  };

  app.post('/api/config/themes/package', express.raw({ type: () => true, limit: THEME_PACKAGE_MAX_BYTES }), async (req, res) => {
    try {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const query = packageQuery.safeParse(req.query).data;
      if (query?.mode === 'inspect') {
        res.json(await themes.inspectThemePackage(bytes));
        return;
      }
      installed(res, await themes.installThemePackage(bytes, { digest: query?.digest ?? '', replace: query?.replace ? { id: query.replace, revision: query.revision ?? '' } : null }));
    } catch (error) {
      sendPackageError(res, error instanceof ThemePackageError ? error : null);
    }
  });

  app.post('/api/config/themes/package/from-url', express.json({ limit: '8kb' }), async (req, res) => {
    try {
      const body = fromUrlBody.safeParse(req.body).data;
      const bytes = await themes.downloadThemePackage(body?.url ?? '');
      if (body?.mode === 'inspect') {
        res.json(await themes.inspectThemePackage(bytes));
        return;
      }
      installed(res, await themes.installThemePackage(bytes, { digest: body?.digest ?? '', replace: body?.replace ? { id: body.replace, revision: body.revision ?? '' } : null }));
    } catch (error) {
      sendPackageError(res, error instanceof ThemePackageError ? error : null);
    }
  });

  app.get('/api/config/themes/:id/package', async (req, res) => {
    try {
      const pack = await themes.exportThemePackage(req.params.id ?? '');
      if (!pack) {
        res.status(404).json({ error: 'not-found' });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${pack.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pack.bytes);
    } catch {
      res.status(500).json({ error: 'read' });
    }
  });

  const sendAsset = async (req: Request, res: Response, read: () => Promise<{ bytes: Buffer; type: string; revision: string } | null>) => {
    try {
      const asset = await read();
      if (!asset) {
        res.status(404).json({ error: 'not-found' });
        return;
      }
      res.setHeader('Content-Type', asset.type);
      res.setHeader('Content-Security-Policy', INERT_IMAGE_CSP);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', req.query.v === asset.revision ? 'private, max-age=31536000, immutable' : 'no-store');
      res.send(asset.bytes);
    } catch {
      res.status(500).json({ error: 'read' });
    }
  };

  app.get('/api/config/themes/:id/background-image', (req, res) => sendAsset(req, res, () => themes.readThemeBackgroundImage(req.params.id ?? '')));

  app.get('/api/config/themes/:id/font/:slot', (req, res) => {
    const slot = THEME_FONT_SLOTS.find((candidate) => candidate === req.params.slot);
    if (!slot) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    return sendAsset(req, res, () => themes.readThemeFont(req.params.id ?? '', slot));
  });

  app.delete('/api/config/themes/:id', async (req, res) => {
    try {
      await themes.deleteImportedTheme(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(error instanceof ThemeImportStorageError ? error.status : 500).json({ error: 'delete' });
    }
  });
};

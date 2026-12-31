import express from 'express';
import { z } from 'zod';
import { isPlainObject } from '../shared/object-guards.js';
import { INERT_IMAGE_CSP } from './project-icon-routes.js';
import { THEME_FONT_SLOTS } from './theme-assets.js';
import { registerThemeCatalogRoutes } from './theme-catalog.js';
import { THEME_PACKAGE_MAX_BYTES, ThemePackageError } from './theme-package.js';
import { ThemeImportStorageError } from './theme-runtime.js';
import type * as API from '../../../contracts/lib/appearance/theme-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';
export type { ThemeRoutesRuntime } from '../../../contracts/lib/appearance/theme-routes.js';

const choice = z.object({
  mode: z.literal('inspect').optional(), digest: z.string().max(128).optional(),
  replace: z.string().max(256).optional(), revision: z.string().max(128).optional(),
});
const link = choice.extend({ url: z.string().max(2048) });
type Asset = Awaited<ReturnType<API.ThemeRoutesRuntime['readThemeBackgroundImage']>>;
const route = '/api/config/themes';

export const registerThemeRoutes: typeof API.registerThemeRoutes = (app, themes) => {
  app.get(route, async (_req, res) => {
    try {
      res.json({ themes: await themes.readCustomThemesFromDisk() });
    } catch (error) {
      console.error('Failed to load custom themes:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load custom themes' });
    }
  });
  app.post(route, async (req, res) => {
    try {
      const theme = await themes.saveImportedTheme(isPlainObject(req.body) ? req.body.theme : undefined);
      res.status(201).json({ theme });
    } catch (error) {
      if (error instanceof ThemeImportStorageError) return res.status(error.status).json({ error: error.code });
      console.error('[themes] Failed to save imported theme');
      res.status(500).json({ error: 'save' });
    }
  });
  registerThemeCatalogRoutes(app);

  async function installPackage(res: Response, options: z.infer<typeof choice> | undefined, read: () => Promise<Buffer>) {
    try {
      const bytes = await read();
      if (options?.mode === 'inspect') return res.json(await themes.inspectThemePackage(bytes));
      const replace = options?.replace ? { id: options.replace, revision: options.revision ?? '' } : null;
      const theme = await themes.installThemePackage(bytes, { digest: options?.digest ?? '', replace });
      return theme ? res.status(201).json({ theme }) : res.status(500).json({ error: 'save' });
    } catch (error) {
      if (error instanceof ThemePackageError) {
        return res.status(error.status).json({ error: error.code, ...(error.themeName && { name: error.themeName }) });
      }
      console.error('[themes] Failed to install a theme package');
      return res.status(500).json({ error: 'save' });
    }
  }
  app.post(`${route}/package`, express.raw({ type: () => true, limit: THEME_PACKAGE_MAX_BYTES }), (req: Request, res) =>
    installPackage(res, choice.safeParse(req.query).data, async () => Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)));
  app.post(`${route}/package/from-url`, express.json({ limit: '8kb' }), (req: Request, res) => {
    const { data } = link.safeParse(req.body);
    return installPackage(res, data, () => themes.downloadThemePackage(data?.url ?? ''));
  });
  app.get(`${route}/:id/package`, async (req, res) => {
    try {
      const pack = await themes.exportThemePackage(req.params.id ?? '');
      if (!pack) return res.status(404).json({ error: 'not-found' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${pack.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pack.bytes);
    } catch {
      res.status(500).json({ error: 'read' });
    }
  });

  async function sendAsset(req: Request, res: Response, read: () => Promise<Asset>) {
    try {
      const asset = await read();
      if (!asset) return res.status(404).json({ error: 'not-found' });
      res.setHeader('Content-Type', asset.type);
      res.setHeader('Content-Security-Policy', INERT_IMAGE_CSP);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', req.query.v === asset.revision ? 'private, max-age=31536000, immutable' : 'no-store');
      res.send(asset.bytes);
    } catch {
      res.status(500).json({ error: 'read' });
    }
  }
  app.get(`${route}/:id/background-image`, (req, res) => sendAsset(req, res, () => themes.readThemeBackgroundImage(req.params.id ?? '')));
  app.get(`${route}/:id/font/:slot`, (req, res) => {
    const slot = THEME_FONT_SLOTS.find(name => name === req.params.slot);
    return slot ? sendAsset(req, res, () => themes.readThemeFont(req.params.id ?? '', slot)) : res.status(404).json({ error: 'not-found' });
  });
  app.delete(`${route}/:id`, async (req, res) => {
    try {
      await themes.deleteImportedTheme(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(error instanceof ThemeImportStorageError ? error.status : 500).json({ error: 'delete' });
    }
  });
};

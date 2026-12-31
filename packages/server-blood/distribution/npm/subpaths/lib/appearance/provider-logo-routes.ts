import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { INERT_IMAGE_CSP, injectSvgRootColor } from './project-icon-routes.js';
import { providerLogoId } from './provider-logo-id.js';
import type * as API from '../../../contracts/lib/appearance/provider-logo-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';
export type * from '../../../contracts/lib/appearance/provider-logo-routes.js';

type Upload = { error: string; bytes?: undefined } | { error?: undefined; mime: string; bytes: Buffer };
const readUpload = binding<(dataUrl: string, types: Map<string, string>) => Upload>('appearance.logoUpload');
const extensions = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'], ['image/svg+xml', 'svg']]);
const route = '/api/provider/:providerId/logo';

export const PROVIDER_LOGO_MIMES: typeof API.PROVIDER_LOGO_MIMES = Object.freeze([...extensions.keys()]);
export const PROVIDER_LOGO_MAX_BYTES = 1024 * 1024;
export const themedLogoSvg: typeof API.themedLogoSvg = (data, theme) => {
  const color = theme === 'light' ? '#111111' : theme === 'dark' ? '#f5f5f5' : null;
  return color && injectSvgRootColor(data.toString('utf8'), color);
};

const uploadBody = z.object({ dataUrl: z.string().catch('') }).catch({ dataUrl: '' });
const storedLogo = z.object({ mime: z.string().refine(mime => extensions.has(mime)), updatedAt: z.number().int().positive() });
const logoList = z.record(z.string(), z.unknown()).catch({});

export const registerProviderLogoRoutes: typeof API.registerProviderLogoRoutes = (app, dependencies) => {
  const { fsPromises: fs, path, crypto, readSettingsFromDiskMigrated, persistResolvedSettings } = dependencies;
  const folder = path.join(dependencies.openchamberDataDir, 'provider-logos');
  const serialize = createKeyedSerializer();
  const prefix = (id: string) => `provider-${crypto.createHash('sha1').update(id).digest('hex')}-`;
  const fileOf = (id: string, logo: API.ProviderLogo) => path.join(folder, `${prefix(id)}${logo.updatedAt}.${extensions.get(logo.mime)}`);
  let last = 0;

  async function removeFiles(id: string, keep: string | null) {
    try {
      const names = (await fs.readdir(folder)).filter(name => name.startsWith(prefix(id)));
      await Promise.all(names.map(name => path.join(folder, name)).filter(file => file !== keep).map(file => fs.unlink(file).catch(error => {
        if (!isMissingFileError(error)) throw error;
      })));
    } catch (error) {
      if (!isMissingFileError(error)) console.warn('Failed to remove old provider logo files:', error);
    }
  }
  async function save(id: string, logo: API.ProviderLogo | null) {
    const settings = await persistResolvedSettings(current => {
      const logos = Object.entries(current.customProviderLogos ?? {}).filter(([key]) => key !== id);
      return { customProviderLogos: Object.fromEntries(logo ? [...logos, [id, logo]] : logos) };
    });
    const stored = logoList.parse(settings?.customProviderLogos)[id];
    if (logo ? storedLogo.safeParse(stored).data?.updatedAt !== logo.updatedAt : stored) throw new Error('The provider logo setting was not saved');
  }
  function handler(verb: string, run: (req: Request, res: Response, id: string) => Promise<Response>) {
    return async (req: Request, res: Response) => {
      const id = providerLogoId.safeParse(req.params.providerId).data;
      if (!id) return res.status(400).json({ error: 'providerId is required' });
      try {
        return await run(req, res, id);
      } catch (error) {
        console.warn(`Failed to ${verb} provider logo:`, error);
        return res.status(500).json({ error: `Failed to ${verb} provider logo` });
      }
    };
  }

  app.get(route, handler('read', async (req, res, id) => {
    const missing = () => res.status(404).json({ error: 'Provider logo not found' });
    const { data: logo } = storedLogo.safeParse(logoList.parse((await readSettingsFromDiskMigrated())?.customProviderLogos)[id]);
    if (!logo) return missing();
    let data;
    try {
      data = await fs.readFile(fileOf(id, logo));
    } catch (error) {
      if (isMissingFileError(error)) return missing();
      throw error;
    }
    const { mime } = logo;
    const svg = mime === 'image/svg+xml';
    const { theme, format } = req.query ?? {};
    res.setHeader('Content-Security-Policy', INERT_IMAGE_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (format === 'preview') {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ mime, base64: Buffer.from((svg ? themedLogoSvg(data, theme) : null) ?? data).toString('base64') });
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Type', svg ? `${mime}; charset=utf-8` : mime);
    return res.send((svg ? themedLogoSvg(data, Array.isArray(theme) ? theme[0] : theme) : null) ?? data);
  }));

  app.put(route, handler('upload', async (req, res, id) => {
    const upload = readUpload(uploadBody.parse(req.body).dataUrl, extensions);
    if (upload.error !== undefined) return res.status(400).json({ error: upload.error });
    const logo = await serialize(id, async () => {
      last = Math.max(Date.now(), last + 1);
      const next = { mime: upload.mime, updatedAt: last };
      const file = fileOf(id, next);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(file, upload.bytes);
      try {
        await save(id, next);
      } catch (error) {
        await fs.unlink(file).catch(() => undefined);
        throw error;
      }
      await removeFiles(id, file);
      return next;
    });
    return res.json({ logo });
  }));

  app.delete(route, handler('remove', async (_req, res, id) => {
    await serialize(id, async () => {
      await save(id, null);
      await removeFiles(id, null);
    });
    return res.json({ logo: null });
  }));
};

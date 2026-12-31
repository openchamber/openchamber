import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import { openThemeArchive } from './theme-archive.js';
import type * as API from '../../../contracts/lib/appearance/theme-catalog.js';
export type { CatalogTheme } from '../../../contracts/lib/appearance/theme-catalog.js';

type Catalog = ReturnType<typeof API.createThemeCatalog>;
const identifier = z.string().min(1).max(160).regex(/^[\w-]+$/);
const release = z.string().min(1).max(80).regex(/^[\w.+-]+$/);
const identity = z.object({ namespace: identifier, name: identifier, version: release });
const query = z.object({ query: z.string().trim().max(160) });
const listing = identity.extend({
  displayName: z.string().optional(), description: z.string().nullish(), files: z.object({ icon: z.string().optional() }),
});
const results = z.object({ extensions: z.array(listing).max(60) });
const detail = listing.extend({ files: z.object({ download: z.string(), sha256: z.string() }) });
const contribution = z.object({
  label: z.string().min(1).max(160), path: z.string().min(1).max(1024),
  uiTheme: z.enum(['vs', 'vs-dark', 'hc-black', 'hc-light']).optional(),
});
const manifest = z.object({
  publisher: identifier, name: identifier, version: release,
  contributes: z.object({ themes: z.array(contribution).min(1).max(40) }),
});
const style = z.object({ foreground: z.string().optional() });
const rules = z.array(z.object({ scope: z.union([z.string(), z.array(z.string())]).optional(), settings: style }));
const colors = z.record(z.string(), z.unknown()).default({}).transform(values => Object.fromEntries(
  Object.entries(values).filter(([, color]) => color === null || isString(color)),
));
const layer = z.object({
  name: z.string().optional(), type: z.string().optional(), include: z.string().optional(), colors,
  tokenColors: z.union([z.string(), rules]).optional(), semanticHighlighting: z.boolean().optional(),
  semanticTokenColors: z.record(z.string(), z.union([z.string(), style])).optional(),
});
type Theme = Omit<z.infer<typeof layer>, 'include'>;
const plainJson = binding<(text: string) => string>('appearance.plainJson');
const pathOf = binding<(from: string, reference: string) => string>('appearance.themePath');
const stack = binding<(parent: Theme | null, own: Theme, tokens: z.infer<typeof rules>) => Theme>('appearance.themeLayer');
const kinds = new Map([['vs', 'light'], ['vs-dark', 'dark']]);
const hosts = new Set(['open-vsx.org', 'openvsx.eclipsecontent.org']);

function trusted(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.port || url.username || url.password) throw new Error('Unexpected catalog host');
  return url;
}

async function download(address: string, limit: number, signal: AbortSignal, request: typeof fetch) {
  let url = address;
  for (let hops = 0; hops < 4; hops++) {
    const response = await request(trusted(url), { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get('location') ?? '', url).href;
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw new Error('Catalog request failed');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        size += part.value.byteLength;
        if (size > limit) throw new Error('Catalog response too large');
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    return Buffer.concat(chunks, size);
  }
  throw new Error('Too many catalog redirects');
}

function readJson<Schema extends z.ZodType>(text: string, schema: Schema): z.output<Schema> {
  return schema.parse(JSON.parse(plainJson(text)));
}

function isColorTheme(item: z.infer<typeof listing>) {
  const name = item.displayName || item.name;
  return item.namespace !== 'vscode' && !/\bicons?\b/i.test(name)
    && /theme|colou?r|palette|\bdark\b|\blight\b/i.test(`${name} ${item.description ?? ''}`);
}

function createLoader(read: ReturnType<typeof openThemeArchive>, signal: AbortSignal) {
  let reads = 0;
  return async function load(file: string, parents: string[] = []): Promise<Theme> {
    signal.throwIfAborted();
    if (parents.includes(file) || parents.length >= 8 || ++reads > 320) throw new Error('Too many theme references');
    const own = readJson(await read(file), layer);
    const parent = own.include ? await load(pathOf(file, own.include), [...parents, file]) : null;
    const { tokenColors } = own;
    return stack(parent, own, isString(tokenColors) ? readJson(await read(pathOf(file, tokenColors)), rules) : tokenColors ?? []);
  };
}

export const createThemeCatalog: typeof API.createThemeCatalog = ({ fetchImpl = fetch } = {}) => {
  const search: Catalog['search'] = async (input, signal = AbortSignal.timeout(15000)) => {
    const { query: text } = query.parse(input);
    const url = new URL('https://open-vsx.org/api/-/search');
    url.search = new URLSearchParams(text ? { query: text, category: 'Themes', size: '24', sortBy: 'relevance' }
      : { category: 'Themes', size: '60', sortBy: 'downloadCount', sortOrder: 'desc' }).toString();
    const { extensions } = results.parse(JSON.parse((await download(url.href, 1024 * 1024, signal, fetchImpl)).toString('utf8')));
    return (text ? extensions : extensions.filter(isColorTheme).slice(0, 24)).map(({ namespace, name, version, displayName, files: { icon } }) => ({
      namespace, name, version, label: displayName || name,
      icon: icon && URL.canParse(icon) && hosts.has(new URL(icon).hostname) ? trusted(icon).href : null,
    }));
  };

  const readPackage: Catalog['readPackage'] = async (input, signal = AbortSignal.timeout(45000)) => {
    const { namespace, name, version } = identity.parse(input);
    const get = async (url: string, limit: number) => download(url, limit, signal, fetchImpl);
    const { files } = detail.parse(JSON.parse((await get(`https://open-vsx.org/api/${namespace}/${name}/${version}`, 512 * 1024)).toString('utf8')));
    const bytes = await get(files.download, 20 * 1024 * 1024);
    const [checksum] = (await get(files.sha256, 256)).toString('utf8').trim().split(/\s+/);
    if (createHash('sha256').update(bytes).digest('hex') !== checksum?.toLowerCase()) throw new Error('VSIX checksum mismatch');
    const read = openThemeArchive(bytes);
    const pack = readJson(await read('extension/package.json'), manifest);
    if (pack.publisher.toLowerCase() !== namespace.toLowerCase() || pack.name !== name || pack.version !== version) throw new Error('VSIX identity mismatch');
    const load = createLoader(read, signal);
    const themes: API.CatalogTheme[] = [];
    let total = 0;
    for (const { path, label, uiTheme } of pack.contributes.themes) {
      try {
        const theme = await load(pathOf('extension/package.json', path));
        theme.name = label;
        if (uiTheme) theme.type = kinds.get(uiTheme) ?? uiTheme;
        const text = JSON.stringify(theme);
        const size = Buffer.byteLength(text);
        total += size;
        if (size > 512 * 1024 || total > 10 * 1024 * 1024) throw new Error('Resolved themes too large');
        themes.push({ path, name: label, text, error: false });
      } catch {
        signal.throwIfAborted();
        themes.push({ path, name: label, text: '', error: true });
      }
    }
    return themes;
  };
  return { search, readPackage };
};

export const registerThemeCatalogRoutes: typeof API.registerThemeCatalogRoutes = (app, catalog = createThemeCatalog()) => {
  function register(action: string, schema: z.ZodType, run: Catalog['search'] | Catalog['readPackage']) {
    app.post(`/api/config/themes/catalog/${action}`, async (req, res) => {
      const input = schema.safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: 'invalid' });
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.on('close', cancel);
      try {
        res.json({ items: await run(input.data, AbortSignal.any([controller.signal, AbortSignal.timeout(45000)])) });
      } catch {
        if (!res.destroyed) res.status(502).json({ error: 'catalog' });
      } finally {
        res.off('close', cancel);
      }
    });
  }
  register('search', query, catalog.search);
  register('package', identity, catalog.readPackage);
};

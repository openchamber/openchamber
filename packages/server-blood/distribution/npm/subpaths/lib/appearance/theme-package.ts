import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { stripImageMetadata } from './image-metadata.js';
import { openZipArchive, writeStoredZip } from './theme-archive.js';
import { BACKGROUND_IMAGE, FONT_FILE, THEME_FONT_SLOTS, themeBackgroundImage, withThemeBackgroundImage } from './theme-assets.js';
import type { ThemeFontFiles, ThemeAssetKind } from './theme-assets.js';
import type * as API from '../../../contracts/lib/appearance/theme-package.js';
export type { ThemePackageConflict } from '../../../contracts/lib/appearance/theme-package.js';

export const THEME_PACKAGE_MAX_BYTES = 48 * 1024 * 1024;
export class ThemePackageError extends Error {
  code: API.ThemePackageError['code'];
  status: number;
  themeName: string | null;
  constructor(code: API.ThemePackageError['code'], status: number, themeName: string | null = null) {
    super(code);
    this.code = code;
    this.status = status;
    this.themeName = themeName;
  }
}

const valid = binding<(id: string) => boolean>('theme.id');
const trusted = binding<(url: URL) => boolean>('theme.trusted');
const documentName = binding<(names: string[]) => string | null>('theme.document');
const filename = binding<(id: string, slot: string, hash: string, name: string) => string>('theme.assetName');
type Target = { id: string; revision: string };
const conflict = binding<(id: string, name: string, existing: { name: string } | undefined, target: Target | null) =>
  API.ThemePackageConflict | null>('theme.conflict');
const check = binding<(conflict: API.ThemePackageConflict | null, replace: Target | null) =>
  'locked' | 'conflict' | 'changed' | null>('theme.replace');
const fonts = z.object({ ui: z.string().optional(), code: z.string().optional() });
const schema = z.looseObject({ background: z.looseObject({ image: z.string().optional() }).optional(), fontFiles: fonts.optional() });
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const missing = (e: unknown) => e !== null && typeof e === 'object' && 'code' in e && e.code === 'ENOENT';
const invalid = () => new ThemePackageError('invalid', 400);
const downloadError = () => new ThemePackageError('download', 502);
function limit(size: number, max = THEME_PACKAGE_MAX_BYTES) {
  if (size > max) throw new ThemePackageError('size', 413);
}
function source(raw: string) {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (!url || !trusted(url)) throw new ThemePackageError('source', 400);
  return url;
}
async function download(value: string, fetchImpl: typeof fetch = fetch) {
  let url = source(value);
  const signal = AbortSignal.timeout(60000);
  for (let hop = 0; hop < 4; hop++) {
    let response: Response;
    try { response = await fetchImpl(url, { signal, redirect: 'manual' }); } catch { throw downloadError(); }
    const body = response.body;
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await body?.cancel();
      url = source(new URL(response.headers.get('location') ?? '', url).href);
      continue;
    }
    if (!response.ok || !body) {
      await body?.cancel();
      throw downloadError();
    }
    if (Number(response.headers.get('content-length')) > THEME_PACKAGE_MAX_BYTES) {
      await body.cancel();
      throw new ThemePackageError('size', 413);
    }
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return Buffer.concat(chunks, length);
        length += chunk.value.byteLength;
        limit(length);
        chunks.push(chunk.value);
      }
    } catch (error) {
      throw error instanceof ThemePackageError ? error : downloadError();
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  throw downloadError();
}

type File = { name: string; data: Buffer };
export const createThemePackages: typeof API.createThemePackages = ({
  fsPromises: fs, path, themesDir, listThemes, normalizeThemeJson, readAsset, maxThemeJsonBytes,
}) => {
  const file = (name: string) => path.join(themesDir, name);
  const remove = (name: string) => fs.unlink(file(name)).catch(() => undefined);
  const find = async (id: string) => (await listThemes()).find(item => item.metadata.id === id);
  let tail: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T>) {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  }
  async function writeAtomically(name: string, data: Buffer | string) {
    const temp = `${randomUUID()}.tmp`;
    try {
      await fs.writeFile(file(temp), data, { mode: 0o600, flag: 'wx' });
      await fs.rename(file(temp), file(name));
    } finally {
      await remove(temp);
    }
  }
  async function removePackageAssets(id: string, keep: ReadonlySet<string> = new Set()) {
    if (!valid(id)) return;
    const pattern = new RegExp(`^${id.replaceAll('.', '\\.')}-(background|ui|code)-[0-9a-f]{8}\\.(png|jpe?g|webp|woff2?|ttf|otf)$`, 'i');
    let names;
    try { names = await fs.readdir(themesDir); } catch (error) {
      if (missing(error)) return;
      throw error;
    }
    const shared = new Set<string>();
    for (const theme of await listThemes()) {
      if (theme.metadata.id === id) continue;
      const selected = fonts.safeParse(theme.fontFiles).data;
      for (const name of [themeBackgroundImage(theme), selected?.ui, selected?.code]) if (name) shared.add(name.toLowerCase());
    }
    for (const name of names) {
      const key = name.toLowerCase();
      if (pattern.test(name) && !keep.has(key) && !shared.has(key)) await remove(name);
    }
  }
  async function prepare(bytes: Buffer) {
    limit(bytes.length);
    let archive: ReturnType<typeof openZipArchive>;
    try {
      archive = openZipArchive(bytes, { maxEntries: 16, maxTotalBytes: THEME_PACKAGE_MAX_BYTES, maxFileBytes: 16777216 });
    } catch { throw invalid(); }
    const json = documentName(archive.names);
    if (!json) throw invalid();
    const read = (name: string) => archive.read(name).catch(() => { throw invalid(); });
    const data = await read(json);
    limit(data.length, maxThemeJsonBytes);
    let raw;
    try { raw = JSON.parse(data.toString('utf8')); } catch { throw invalid(); }
    const normalized = normalizeThemeJson(raw);
    const parsed = schema.safeParse(raw);
    if (!normalized || !parsed.success || !valid(normalized.metadata.id)) throw invalid();
    const { id, name } = normalized.metadata;
    const theme = { ...parsed.data, metadata: normalized.metadata, backgroundImageRevision: undefined, fontFileRevisions: undefined };
    const assets: File[] = [];
    async function take(original: string, slot: string, kind: ThemeAssetKind) {
      if (original.includes('/') || !archive.names.includes(original) || !kind.name.test(original)) throw invalid();
      const contents = await read(original);
      if (!contents.length || contents.length > kind.maxBytes || !kind.sniff(contents)) throw invalid();
      const target = filename(id, slot, hash(contents), original);
      assets.push({ name: target, data: contents });
      return target;
    }
    const image = parsed.data.background?.image;
    if (image !== undefined) theme.background = withThemeBackgroundImage(theme, await take(image, 'background', BACKGROUND_IMAGE));
    if (parsed.data.fontFiles) {
      const installed: ThemeFontFiles = {};
      for (const slot of THEME_FONT_SLOTS) {
        const font = parsed.data.fontFiles[slot];
        if (font !== undefined) installed[slot] = await take(font, slot, FONT_FILE);
      }
      theme.fontFiles = installed;
    }
    const contents = `${JSON.stringify(theme, null, 2)}\n`;
    limit(Buffer.byteLength(contents), maxThemeJsonBytes);
    return { contents, assets, id, name, digest: hash(bytes) };
  }
  async function destination(id: string) {
    const target = file(`${id}.json`);
    const locked = { id: '', revision: '' };
    try {
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.size > maxThemeJsonBytes) return locked;
      const text = await fs.readFile(target, 'utf8');
      const revision = hash(text);
      try { return { id: normalizeThemeJson(JSON.parse(text))?.metadata.id ?? '', revision }; }
      catch { return { id: '', revision }; }
    } catch (error) { return missing(error) ? null : locked; }
  }
  async function conflictFor({ id, name }: { id: string; name: string }) {
    return conflict(id, name, (await find(id))?.metadata, await destination(id));
  }
  async function unchanged({ name, data }: File) {
    try {
      const stat = await fs.lstat(file(name));
      return stat.isFile() && stat.size === data.length && (await fs.readFile(file(name))).equals(data);
    } catch { return false; }
  }
  return {
    serialize, download, writeAtomically, removePackageAssets,
    async inspect(bytes) {
      const plan = await prepare(bytes);
      return { theme: JSON.parse(plan.contents), digest: plan.digest, conflict: await conflictFor(plan) };
    },
    install: (bytes, { digest, replace }) => serialize(async () => {
      const plan = await prepare(bytes);
      if (plan.digest !== digest) throw new ThemePackageError('changed', 409);
      const existing = await conflictFor(plan);
      const refusal = check(existing, replace);
      if (refusal) throw new ThemePackageError(refusal, 409, refusal === 'changed' ? null : existing?.name);
      await fs.mkdir(themesDir, { recursive: true });
      const added: string[] = [];
      try {
        for (const asset of plan.assets) {
          if (await unchanged(asset)) continue;
          const exists = await fs.lstat(file(asset.name)).then(() => true, () => false);
          await writeAtomically(asset.name, asset.data);
          if (!exists) added.push(asset.name);
        }
        await writeAtomically(`${plan.id}.json`, plan.contents);
      } catch (error) {
        for (const name of added) await remove(name);
        throw error;
      }
      await removePackageAssets(plan.id, new Set(plan.assets.map(asset => asset.name.toLowerCase())));
      return await find(plan.id) ?? null;
    }),
    exportPackage: id => serialize(async () => {
      const theme = await find(id);
      if (!theme || !valid(id)) return null;
      const files: File[] = [];
      async function append(name: string | undefined, kind: ThemeAssetKind) {
        if (name === undefined) return false;
        if (files.some(item => item.name === name)) return true;
        const asset = await readAsset(name, kind);
        if (!asset) return false;
        files.push({ name, data: kind === BACKGROUND_IMAGE ? Buffer.from(stripImageMetadata(asset.bytes)) : asset.bytes });
        return true;
      }
      const requested = fonts.safeParse(theme.fontFiles).data;
      const kept: ThemeFontFiles = {};
      for (const slot of THEME_FONT_SLOTS) {
        if (await append(requested?.[slot], FONT_FILE)) kept[slot] = requested?.[slot];
      }
      const image = themeBackgroundImage(theme);
      const json = {
        ...theme, backgroundImageRevision: undefined, fontFileRevisions: undefined,
        background: withThemeBackgroundImage(theme, await append(image, BACKGROUND_IMAGE) ? image : undefined),
        fontFiles: Object.keys(kept).length ? kept : undefined,
      };
      files.unshift({ name: `${id}.json`, data: Buffer.from(`${JSON.stringify(json, null, 2)}\n`) });
      return { bytes: writeStoredZip(files), fileName: `${id}.octheme` };
    }),
  };
};

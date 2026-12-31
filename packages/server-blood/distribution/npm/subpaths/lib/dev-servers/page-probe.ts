import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/dev-servers/page-probe.js';
import type { DevServerPageProbe, DevServerPageTarget } from '../../../contracts/lib/dev-servers/page-probe.js';
export type { DevServerPage, DevServerPageProbe, DevServerPageProber, DevServerPageProberOptions, DevServerPageTarget } from '../../../contracts/lib/dev-servers/page-probe.js';

export const extractPageTitle = binding<typeof API.extractPageTitle>('devServer.title');
export const extractIconHref = binding<typeof API.extractIconHref>('devServer.icon');
const frame = binding<(bytes: Buffer, limit: number) => { png: boolean; entry: number; offset: number; size: number } | null>('devServer.ico');
const iconLimit = 32768;
const icoTypes = ['image/x-icon', 'image/vnd.microsoft.icon'];
const iconTypes = [...icoTypes, 'image/png', 'image/svg+xml', 'image/gif', 'image/jpeg', 'image/webp'];
const pageTypes = ['text/html', 'application/xhtml+xml'];
const typeOf = (response: Response) => (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
const discard = async (response: Response) => { await response.body?.cancel().catch(() => {}); };
async function readLimited(response: Response, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readHead(response: Response) {
  const decoder = new TextDecoder();
  let html = '';
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      html += decoder.decode(chunk, { stream: true });
      if (size >= 262144 || /<\/head\s*>/i.test(html)) break;
    }
  } catch { return html; }
  return html;
}
function smallestIcon(ico: Buffer) {
  const found = frame(ico, iconLimit);
  if (!found) return null;
  const { png, entry, offset, size } = found;
  const image = ico.subarray(offset, offset + size);
  if (png) return { type: 'image/png', bytes: image };
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  ico.copy(header, 6, entry, entry + 8);
  header.writeUInt32LE(size, 14);
  header.writeUInt32LE(22, 18);
  return { type: 'image/x-icon', bytes: Buffer.concat([header, image]) };
}
async function readIcon(load: typeof fetch, target: URL, page: URL) {
  if (target.protocol === 'data:') {
    const type = /^data:(image\/[a-z0-9.+-]+)(;base64)?,/i.exec(target.href)?.[1]?.toLowerCase();
    return type && iconTypes.includes(type) && target.href.length <= iconLimit * 2 ? target.href : null;
  }
  if (target.origin !== page.origin) return null;
  try {
    const response = await load(target.href, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
    const type = typeOf(response);
    if (!response.ok || !iconTypes.includes(type)) { await discard(response); return null; }
    const ico = icoTypes.includes(type);
    const bytes = await readLimited(response, ico ? 1048576 : iconLimit);
    if (!bytes?.length) return null;
    const icon = ico ? smallestIcon(bytes) : { type, bytes };
    return icon && icon.bytes.length <= iconLimit ? `data:${icon.type};base64,${icon.bytes.toString('base64')}` : null;
  } catch { return null; }
}
async function findIcon(load: typeof fetch, href: string | null, page: URL) {
  const targets = [href, '/favicon.ico'].map(value => value === null ? null : URL.parse(value, page));
  const tried = new Set<string>();
  for (const target of targets) {
    if (!target || tried.has(target.href)) continue;
    tried.add(target.href);
    const icon = await readIcon(load, target, page);
    if (icon) return icon;
  }
  return null;
}
export const probeDevServerPage: typeof API.probeDevServerPage = async (load, port, timeoutMs) => {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = new URL(`http://localhost:${port}/`);
  try {
    for (let hop = 0; hop < 4; hop++) {
      const response = await load(url.href, { redirect: 'manual', signal, headers: { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1' } });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await discard(response);
        const next = new URL(location, url);
        if (next.origin !== url.origin) return { title: null, icon: null };
        url = next;
        continue;
      }
      if (!(response.ok || response.status >= 500) || !pageTypes.includes(typeOf(response))) { await discard(response); return null; }
      const html = await readHead(response);
      return { title: extractPageTitle(html), icon: await findIcon(load, extractIconHref(html), url) };
    }
  } catch { return null; }
  return null;
};
function limiter(limit: number) {
  const waiting: (() => void)[] = [];
  let active = 0;
  return async <T>(task: () => Promise<T>) => {
    if (active < limit) active++;
    else await new Promise<void>(resolve => { waiting.push(resolve); });
    try { return await task(); } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
export const createDevServerPageProber: typeof API.createDevServerPageProber = ({
  fetch: load = globalThis.fetch, now = Date.now, timeoutMs = 10000, ttlMs = 20000, concurrency = 6,
  firstAnswersDeadline = () => new Promise(resolve => { setTimeout(resolve, 800); }),
} = {}) => {
  const answers = new Map<string, { at: number; value: DevServerPageProbe }>();
  const running = new Map<string, Promise<void>>();
  const run = limiter(concurrency);
  let listed = new Set<string>();
  const keyOf = ({ port, pid }: DevServerPageTarget) => `${port}:${pid ?? ''}`;
  function refresh(key: string, port: number) {
    const current = running.get(key);
    if (current) return current;
    const task = run(() => probeDevServerPage(load, port, timeoutMs))
      .then(value => { if (listed.has(key)) answers.set(key, { at: now(), value }); })
      .finally(() => { running.delete(key); });
    running.set(key, task);
    return task;
  }
  return {
    async describe(targets) {
      listed = new Set(targets.map(keyOf));
      for (const key of answers.keys()) if (!listed.has(key)) answers.delete(key);
      const pending = targets.flatMap(target => {
        const key = keyOf(target);
        const known = answers.get(key);
        return known && now() - known.at < ttlMs ? [] : [refresh(key, target.port)];
      });
      if (pending.length) await Promise.race([Promise.all(pending), firstAnswersDeadline()]);
      const pages = new Map<number, DevServerPageProbe>();
      for (const target of targets) {
        const known = answers.get(keyOf(target));
        if (known) pages.set(target.port, known.value);
      }
      return pages;
    },
  };
};

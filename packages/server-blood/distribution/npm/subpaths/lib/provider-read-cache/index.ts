import { binding } from '../../native.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import type { createProviderReadCache as Create, ProviderReadBody as Body, ProviderReadCacheOptions as Options,
  RefreshedSourceControlItem, RefreshedTrackerItem } from '../../../contracts/lib/provider-read-cache/index.js';

type Route = { provider: string; prefix: string; tracker: boolean; ttl: number; op: 'refresh' | 'mutate' | 'read' };
type Item = RefreshedSourceControlItem | RefreshedTrackerItem;
type Flight = { stale: boolean; promise: Promise<{ body: Body } | null> };
type Request = Parameters<ReturnType<typeof Create>['middleware']>[0];
const route = binding<(req: Request, providers: string[], trackers: Options['trackers'], pattern: RegExp) => Route | null>('core.readRoute');
const scope = binding<(query: URLSearchParams, tracker: boolean) => Item | string | null>('core.readScope');
const match = binding<(item: Item | string, path: string, query: URLSearchParams, body: Body, link: RegExp) => boolean>('core.readMatch');
const remember = binding<(entries: Map<string, { expiresAt: number; body: Body }>, key: string, body: Body, status: number, stale: boolean, measure: typeof Buffer.byteLength,
  clock: () => number, ttl: number) => boolean>('core.readRemember');
const tracker = /^\/api\/tracker\/([a-z][a-z0-9-]{0,31})\//;
const link = /\/([^/]+)\/([^/]+)\/(?:-\/)?(?:pull|pulls|issues|merge_requests|discussions)\/(\d+)/;
const parse = (url: string) => new URL(url, 'http://localhost');

export const createProviderReadCache: typeof Create = ({
  sourceControlProviderIds = sourceControlProviderDescriptors.list().map(provider => provider.id),
  trackers = { list: () => [] }, now = Date.now, onChange, onItemRefresh,
} = {}) => {
  const entries = new Map<string, { expiresAt: number; body: Body }>();
  const flights = new Map<string, Flight>();
  const clear: ReturnType<typeof Create>['clear'] = (provider, matches) => {
    function picked(key: string, body: Body) {
      const [owner, prefix] = key.split('|', 2);
      if (provider && owner !== provider) return false;
      if (!matches) return true;
      const url = parse(key.slice(owner.length + prefix.length + 2));
      return matches(url.pathname.slice(prefix.length), url.searchParams, body);
    }
    for (const [key, entry] of entries) if (picked(key, entry.body)) entries.delete(key);
    for (const [key, flight] of flights) {
      if (!picked(key, undefined)) continue;
      flight.stale = true;
      flights.delete(key);
    }
  };
  return {
    clear,
    middleware(req, res, next) {
      const selected = route(req, sourceControlProviderIds, trackers, tracker);
      if (!selected) return next();
      const { provider, prefix, op, ttl } = selected;
      function invalidate() { clear(provider); onChange?.(provider); }
      if (op === 'mutate') {
        res.on('finish', () => { if (res.statusCode < 400) invalidate(); });
        return next();
      }
      const url = parse(req.originalUrl);
      if (op === 'refresh') {
        const target = scope(url.searchParams, selected.tracker);
        if (typeof target === 'string' && target !== 'lists') return res.status(400).json({ error: target });
        if (target === null) invalidate();
        else {
          clear(provider, (path, params, body) => match(target, path, params, body, link));
          if (typeof target !== 'string') onItemRefresh?.(provider, target);
        }
        return res.json({ ok: true });
      }
      url.searchParams.sort();
      const key = `${provider}|${prefix}|${url.pathname}?${url.searchParams}`;
      const cached = entries.get(key);
      if (cached && cached.expiresAt > now()) return res.json(cached.body);
      entries.delete(key);
      const pending = flights.get(key);
      if (pending) {
        void pending.promise.then(result => result ? res.status(200).json(result.body) : next());
        return;
      }
      let resolve!: (answer: { body: Body } | null) => void;
      const promise = new Promise<{ body: Body } | null>(accept => { resolve = accept; });
      const flight = { stale: false, promise };
      flights.set(key, flight);
      function finish(result: { body: Body } | null) {
        if (flights.get(key) === flight) flights.delete(key);
        resolve(result);
      }
      const send = res.json.bind(res);
      res.json = body => {
        const share = remember(entries, key, body, res.statusCode, flight.stale, Buffer.byteLength, now, ttl);
        finish(share ? { body } : null);
        return send(body);
      };
      res.on('close', () => finish(null));
      return next();
    },
  };
};

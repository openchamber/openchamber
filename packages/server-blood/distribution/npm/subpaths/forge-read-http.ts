import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ReadableStream } from 'node:stream/web';
import { binding } from './native.js';
import { account, enabled, failure, fields, forwarded, rangeOf, resourceFailure, send, transient, unsupported,
  type Implementation, type Mount, type Session } from './forge-http.js';
import { allowsTopLevelProjects } from './lib/source-control/project-path.js';
import { readBranchTip } from './lib/source-control/change-id.js';
import { withStatusTimeout } from './lib/source-control/status-timeout.js';
import type { Request, Response, Query } from './lib/shared/http-contracts.js';
import type { ProviderDescriptor, ProviderReadContext } from './lib/source-control/provider-contract.js';
import type { SourceControlJson } from '@openchamber/sdk';

type Resources = Implementation['resources'];
const routes = [
  ['/pr/status', 'changeRequests', 'changeRequestStatus'],
  ['/references/labels', 'labels', 'listLabels'],
  ['/references/reviewers', 'reviewers', 'listReviewerCandidates'],
  ['/references', 'referencePicker', 'references'],
  ['/references/detail', 'referencePicker', 'referenceDetail'],
  ['/pr/review/state', 'reviewDrafts', 'reviewState'],
  ['/references/status', 'referencePicker', 'referenceStatuses'],
  ['/uploads/:secret/:filename', 'uploads', 'readUpload'],
  ['/pulls/list', 'changeRequests', 'listChangeRequests'],
  ['/pulls/context', 'changeRequests', 'changeRequestContext'],
  ['/issues/list', 'issues', 'listIssues'],
  ['/issues/get', 'issues', 'getIssue'],
  ['/issues/comments', 'issues', 'issueComments'],
  ['/repo/upstream', 'projects', 'projectUpstream'],
  ['/repo/branches', 'projects', 'projectBranches'],
] as const;
type Method = typeof routes[number][2];
type Parsed = { error: string } | { directory: string; late?: string; after?: string; params: {
  project: { owner: string; name: string }; number: number; branch: string; force: boolean;
  includeDiff: boolean; includeCIDetails: boolean; includeTimeline: boolean; includeReferences: boolean;
  secret: string; filename: string; page: number; state: string; people: string; pulls: string;
  host: string; cursor: string | null; query: string; kind: 'issue' | 'pull' | 'discussion' | 'item';
} };
const parse = binding<(method: Method, query: Query, descriptor: ProviderDescriptor, top: boolean, params: Request['params']) => Parsed>('forges.readParams');
const media = binding<(type: string | null, name: string) => string | null>('forges.uploadType');
type Base = { session: Session; context: ProviderReadContext; remote: string; directory: string };
async function status(mount: Mount, impl: Implementation, res: Response, input: Base & { force: boolean; branch: string }, instance: string) {
  const { cache, descriptor } = mount;
  const { session, context, remote, directory, branch } = input;
  const key = { instance, accountId: session.accountId, credentialRevision: session.credentialRevision, repositoryId: context.repositoryId,
    bindingRevision: context.bindingRevision, directory, branch, remote,
    localTip: descriptor.capabilities.createVia === 'push' ? await readBranchTip(directory, branch) : null };
  const fresh = !input.force && cache.fresh(key);
  if (fresh) return res.json(fresh);
  const epoch = cache.begin();
  try {
    const data = await withStatusTimeout(impl.resources.changeRequestStatus(input), `${descriptor.label} change request status`);
    return res.json(cache.store(key, data, epoch));
  } catch (error) {
    if (!transient(impl, error)) throw error;
    const last = cache.last(key);
    return last ? res.json(last) : res.status(503).json({ error: fields(error).message || `${descriptor.label} is temporarily unavailable` });
  }
}
async function stream(res: Response, upstream: globalThis.Response, filename: string) {
  const type = media(upstream.headers.get('content-type'), filename);
  if (!type || !upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => undefined);
    res.status(upstream.ok ? 415 : upstream.status === 416 ? 416 : 404).end();
    return;
  }
  res.status(upstream.status).setHeader('Content-Type', type);
  for (const header of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
    const value = upstream.headers.get(header);
    if (value) res.setHeader(header, value);
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  const body = upstream.body;
  await pipeline(body instanceof ReadableStream ? Readable.fromWeb(body) : Readable.from(body), res);
}
function required<K extends keyof Resources>(impl: Implementation, key: K) {
  const fn = impl.resources?.[key];
  if (!(fn instanceof Function)) throw Object.assign(new Error('This source control provider does not support this operation'),
    { code: 'SOURCE_CONTROL_CAPABILITY_UNSUPPORTED', status: 501 });
  return fn;
}
async function read(mount: Mount, method: Method, req: Request, res: Response, impl: Implementation, signal?: AbortSignal) {
  const { descriptor, options } = mount;
  const q = req.query;
  const parsed = parse(method, q, descriptor, allowsTopLevelProjects(descriptor), req.params);
  if ('error' in parsed) return res.status(400).json(parsed);
  const { params, directory, late, after } = parsed;
  const instance = mount.instance(req);
  if (late) return res.status(400).json({ error: late });
  const linked = q?.linked === '1' || undefined;
  const trusted = await options.validateReadContext?.({ directory, repositoryId: q?.repositoryId, provider: descriptor.id, instance,
    accountId: q?.accountId, bindingRevision: Number(q?.bindingRevision), primaryRemote: q?.primaryRemote, linked });
  if (!trusted) return res.status(501).json({ error: 'Bound source control status is unavailable' });
  if (after) return res.status(400).json({ error: after });
  const context = linked ? { ...trusted, linked } : trusted;
  const remote = trusted.primaryRemote;
  if (params.kind === 'discussion' && descriptor.capabilities.discussions !== true) return unsupported(res);
  if (method === 'referenceStatuses') return res.json(await required(impl, method)({ directory, context, remote, pulls: params.pulls }));
  if (['references', 'readUpload', 'reviewState', 'referenceDetail', 'listLabels', 'listReviewerCandidates'].includes(method)) required(impl, method);
  const session = await account(impl, instance, trusted.accountId);
  const input = { session, directory, context, remote, ...params };
  switch (method) {
    case 'changeRequestStatus': return status(mount, impl, res, input, instance);
    case 'listLabels':
    case 'listReviewerCandidates': return res.json({ connected: true, items: await required(impl, method)(input) });
    case 'readUpload': {
      if (!signal) throw new TypeError('Missing upload signal');
      const upstream = await required(impl, method)({ ...input, signal, range: rangeOf(req) });
      return stream(res, upstream, input.filename);
    }
    case 'projectBranches': return res.json({ branches: await impl.resources.projectBranches(input) });
    case 'projectUpstream': return res.json(await impl.resources.projectUpstream(input));
    case 'listChangeRequests': return res.json(await impl.resources.listChangeRequests(input));
    case 'changeRequestContext': return res.json(await impl.resources.changeRequestContext(input));
    case 'listIssues': return res.json(await required(impl, method).call(impl.resources, input));
    case 'getIssue': return res.json(await required(impl, method).call(impl.resources, input));
    case 'issueComments': return res.json(await required(impl, method).call(impl.resources, input));
    case 'reviewState': return res.json(await required(impl, method)(input));
    case 'references': {
      const { kind } = input;
      if (kind === 'item') throw new TypeError('Invalid reference kind');
      return res.json(await required(impl, method)({ ...input, kind }));
    }
    case 'referenceDetail': return res.json(await required(impl, method)({ ...input, kind: input.kind === 'discussion' ? 'discussion' : 'item' }));
  }
}
export function mountReads(mount: Mount, mutations: () => void) {
  const { descriptor, target, base, load, options } = mount;
  for (const [suffix, capability, method] of routes) {
    const path = base + suffix;
    if (method === 'listLabels') mutations();
    if (method === 'referenceDetail') {
      target.post<SourceControlJson>(`${base}/references/across`, async (req, res) => {
        if (!descriptor.capabilities.referencePicker) return unsupported(res);
        try {
          const across = required(await load(), 'referencesAcross');
          const validate = options.validateReadContext;
          if (!validate) return res.status(501).json({ error: 'Bound source control read is unavailable' });
          return res.json(await across({ body: req.body ?? {}, validateReadContext: input => validate({ ...input, provider: descriptor.id }) }));
        } catch (error) {
          return forwarded(res, error) ?? res.status(fields(error).status ?? 500).json({
            error: fields(error).message || `${descriptor.label} references request failed`,
          });
        }
      });
    }
    if (!enabled(descriptor.capabilities, capability)) {
      target.get(path, (_, res) => unsupported(res));
      continue;
    }
    target.get(path, async (req, res) => {
      const abort = method === 'readUpload' ? new AbortController() : null;
      if (abort) res.on('close', () => abort.abort());
      let impl;
      try {
        impl = await load();
        return await read(mount, method, req, res, impl, abort?.signal);
      } catch (error) {
        if (abort?.signal.aborted) return;
        if (abort && res.headersSent) { res.destroy(); return; }
        const reply = send(res, failure(error, impl ? 'read' : 'load'));
        if (reply || !impl) return reply ?? undefined;
        return (!abort && forwarded(res, error)) || resourceFailure(mount, res, impl, error);
      }
    });
  }
}

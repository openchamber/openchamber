import { z } from 'zod';
import { binding } from './native.js';
import type { Application, RequestHandler, Response } from './lib/shared/http-contracts.js';
import type { GitRouteDependencies } from '../contracts/lib/git/routes.js';
import { createGitRedactor } from './lib/git/redaction.js';
import { isRecord, isString } from './lib/shared/guards.js';
type Read = Awaited<ReturnType<NonNullable<GitRouteDependencies['getSourceControlBinding']>>>;
type Provider = NonNullable<Read['binding']>['providers'][number];
type Candidate = { remote: { name: string; endpoint: object }; classification: string; transportMode: string; providers: Provider[] };
type Failure = { status: number; code: string; error: string };
const failure = binding<(cause: unknown) => Failure>('git.publicFailure');
type Provenance = NonNullable<Awaited<ReturnType<NonNullable<GitRouteDependencies['contributorProvenance']>['read']>>['provenance']>;
type Passphrase = { passphrase?: string };
const destinations = binding<(read: Read, provenance: Provenance) => Candidate[]>('git.contributorDestinations');
const id = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const passphrase = z.string().max(1024).regex(/^[^\0\r\n]*$/).optional();
const ssh = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('inventory') }),
  z.strictObject({ operation: z.literal('discover'), passphrase }),
  z.strictObject({ operation: z.literal('import'), passphrase, confirmed: z.literal(true), candidateId: id,
    expectedFingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/) }),
]);
const decision = z.strictObject({ digest: z.string(), decision: z.enum(['run', 'skip']) });
const send = (res: Response, status: number, error: string, code: string) => res.status(status).json({ error, code });
const invalid = (res: Response, message: string) => send(res, 400, message, 'INVALID_REQUEST');
const unavailable = (res: Response, message = 'Git network operations are unavailable') => send(res, 501, message, 'RUNTIME_UNSUPPORTED');
const selection = 'Contributor destination selection is unavailable';
const required = (res: Response) => send(res, 409, 'Contributor push destination selection is required', 'DESTINATION_SELECTION_REQUIRED');
const directoryOf = <T>(query: T) => {
  const first = Array.isArray(query) ? query[0] : query;
  return isString(first) ? first.trim() : '';
};
export function networkRoutes(app: Application, options: GitRouteDependencies, load: () => Promise<typeof import('./lib/git/index.js')>) {
  const { networkOperations: api, managedSshInventory: inventory, contributorProvenance: store, getSourceControlBinding: read,
    resolveSourceControlAccount: resolve, errorRedactionSecrets = [] } = options;
  const guarded = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
    try { return await handler(req, res, next); }
    catch (cause) {
      const { status, code, error } = failure(cause);
      const paths = isRecord(req.body) ? [req.body.directory, req.body.destinationPath].filter(isString) : [];
      const reason = createGitRedactor({ secrets: [...errorRedactionSecrets, ...paths] }).error(cause, error);
      console.error('Git network operation request failed:', reason);
      return send(res, status, code === 'INVALID_REQUEST' ? reason : error, code);
    }
  };
  app.post('/api/git/managed-ssh-credentials', async (req, res) => {
    const parsed = ssh.safeParse(req.body);
    if (!parsed.success || Object.getPrototypeOf(req.body) !== Object.prototype) {
      return res.status(400).json({ code: 'INVALID_REQUEST', error: 'Invalid managed SSH inventory request' });
    }
    res.set('Cache-Control', 'no-store');
    if (!inventory) return res.status(501).json({ code: 'RUNTIME_UNSUPPORTED', error: 'Managed SSH inventory is unavailable' });
    const data = parsed.data;
    try {
      if (data.operation === 'inventory') return res.json(await inventory.inventory());
      const secret: Passphrase = {};
      if (data.passphrase !== undefined) secret.passphrase = data.passphrase;
      if (data.operation === 'discover') return res.json(await inventory.discover(secret));
      return res.json(await inventory.import({ candidateId: data.candidateId, expectedFingerprint: data.expectedFingerprint, confirmed: true, ...secret }));
    } catch {
      const messages = { inventory: 'Managed SSH inventory could not be read', discover: 'Managed SSH keys could not be discovered',
        import: 'Managed SSH key could not be imported' };
      return res.status(500).json({ code: 'UNKNOWN', error: messages[data.operation] });
    }
  });
  app.post('/api/git/network-operations', guarded(async (req, res) => {
    if (!api) return unavailable(res);
    const plan = await api.plan(z.json().safeParse(req.body).data ?? null);
    return res.status(201).json(plan);
  }));
  app.post('/api/git/contributor-destinations', guarded(async (req, res) => {
    if (!api?.issueContributorDestination) return unavailable(res, selection);
    const result = await api.issueContributorDestination(z.json().safeParse(req.body).data ?? null);
    return res.status(201).json(result);
  }));
  app.get('/api/git/contributor-destinations', guarded(async (req, res) => {
    const directory = directoryOf(req.query.directory);
    if (!directory || !store?.read || !read) return unavailable(res, selection);
    const [record, snapshot] = await Promise.all([store.read(directory), read(directory)]);
    if (record.provenance?.kind !== 'contributor-fork') return res.json({ kind: 'ordinary' });
    const { binding, repository, revision } = snapshot;
    if (!binding || binding.repositoryId !== record.repositoryId || binding.repositoryId !== repository.repositoryId ||
      revision !== binding.revision) return required(res);
    const cache = new Map<string, Promise<unknown>>();
    const candidates = await Promise.all(destinations(snapshot, record.provenance).map(async ({ providers, ...candidate }) => {
      if (candidate.classification !== 'other' || !resolve) return candidate;
      for (const provider of providers) {
        const key = JSON.stringify([provider.provider, provider.instance, provider.accountId]);
        const pending = cache.get(key) ?? Promise.resolve(resolve(provider)).catch(() => null);
        cache.set(key, pending);
        const account = await pending;
        const user = isRecord(account) ? account.user : null;
        const login = isRecord(user) && String(user.login || user.username || '').toLowerCase();
        if (login && login === provider.repository?.owner?.toLowerCase()) {
          candidate.classification = 'own-fork';
          break;
        }
      }
      return candidate;
    }));
    if (!candidates.length) return required(res);
    return res.json({ kind: 'contributor', repositoryId: binding.repositoryId, bindingRevision: revision,
      configRevision: repository.configRevision, provenanceRevision: record.revision, candidates });
  }));
  for (const verb of ['get', 'post'] as const) {
    app[verb]('/api/git/worktrees/checkout-trust', guarded(async (req, res) => {
      const directory = directoryOf(req.query.directory);
      const body = verb === 'post' ? decision.safeParse(req.body).data : undefined;
      if (verb === 'post' && (!body || !directory)) return invalid(res, 'Invalid checkout trust decision');
      if (verb === 'get' && (!directory || !store?.read)) return invalid(res, 'Contributor worktree is required');
      const git = await load();
      if (!store) throw new TypeError('Contributor provenance is unavailable');
      const record = await store.read(directory);
      if (record.provenance?.kind !== 'contributor-fork') return send(res, 409,
        body ? 'Contributor worktree changed' : 'Contributor worktree is required', 'STALE_CONFIG');
      const headSha = record.provenance.sourceSha;
      if (!isString(headSha)) throw Object.assign(new Error('Contributor worktree HEAD changed'), { code: 'STALE_CONFIG' });
      const source = { ...record.provenance, sourceSha: headSha };
      const inspect = () => git.inspectContributorCheckoutActions(directory, source);
      if (body) {
        if (!api) throw new TypeError('Git network operations are unavailable');
        return res.json(await api.decideCheckoutTrust({ directory, repositoryId: record.repositoryId, ...body, headSha, nullRef: '0'.repeat(40), inspect }));
      }
      const { state, digest, actions } = await inspect();
      return res.json({ state, digest, actions: actions.map(action => ({ kind: action.kind,
        label: action.kind === 'post-checkout-hook' ? 'post-checkout' : action.command })) });
    }));
  }
  for (const action of ['execute', 'get', 'cancel'] as const) {
    const readOnly = action === 'get';
    app[readOnly ? 'get' : 'post'](`/api/git/network-operations/:id${readOnly ? '' : `/${action}`}`, guarded(async (req, res) => {
      const key = id.safeParse(req.params?.id).data;
      const input = req.body;
      if (!key || (!readOnly && input !== undefined && (!input || Object.getPrototypeOf(input) !== Object.prototype || Object.keys(input).length))) {
        return invalid(res, `Invalid Git network operation ${readOnly ? 'ID' : 'request'}`);
      }
      if (!api) return unavailable(res);
      return res.json(await api[action](key));
    }));
  }
  const refuse: RequestHandler = async (req, res) => {
    const directory = req.query.directory;
    if (!isString(directory) || !directory) return res.status(400).json({ error: 'directory parameter is required' });
    try {
      if (store?.read && (await store.read(directory)).provenance?.kind === 'contributor-fork') {
        return send(res, 409, 'Contributor worktrees require an exact managed destination selection', 'DESTINATION_SELECTION_REQUIRED');
      }
    } catch { return send(res, 500, 'Failed to verify contributor worktree provenance', 'UNKNOWN'); }
    return send(res, 409, 'Git network operations require the planned operation API', 'GIT_NETWORK_OPERATION_REQUIRED');
  };
  return refuse;
}

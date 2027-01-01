import type { Canon, Json, Scene, Step } from './types.ts';

const get = (path: string, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'GET', path, query, ...extra,
});
const post = (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'POST', path, query, body, ...extra,
});
const del = (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'DELETE', path, query, body, ...extra,
});
const sh = (command: string): Step => ({ sh: command });

const coords = (keep: Partial<Record<string, string>> = {}): Step[] => [
  get('/api/source-control/repository-context', { directory: '{{repo}}' }, {
    keep: {
      rid: 'repositoryId', cfg: 'configRevision',
      url: 'remotes.0.fetch.displayUrl', fp: 'remotes.0.fetch.fingerprint',
      ...keep,
    },
  }),
  get('/api/source-control/binding', { directory: '{{repo}}' }, { keep: { rev: 'revision' } }),
];

const origin = { name: 'origin', endpoint: { displayUrl: '{{url}}', fingerprint: '{{fp}}' } };
const upstream = { name: 'upstream', endpoint: { displayUrl: '{{url1}}', fingerprint: '{{fp1}}' } };

type PlanOpts = {
  directory?: string; repositoryId?: string; bindingRevision?: Json; configRevision?: string;
  remote?: Json; transportMode?: string; sourceRef?: string; destinationRef?: string;
  fetchScope?: string; forceWithLease?: Json; configureUpstream?: boolean; keep?: Partial<Record<string, string>>;
  omit?: string[];
};

const planBody = (operation: string, opts: PlanOpts = {}): Json => {
  const body: Record<string, Json> = {
    operation,
    directory: opts.directory ?? '{{repo}}',
    repositoryId: opts.repositoryId ?? '{{rid}}',
    bindingRevision: opts.bindingRevision ?? 0,
    configRevision: opts.configRevision ?? '{{cfg}}',
    remote: opts.remote ?? origin,
    transportMode: opts.transportMode ?? 'system',
  };
  if (opts.sourceRef !== undefined) body.sourceRef = opts.sourceRef;
  if (opts.destinationRef !== undefined) body.destinationRef = opts.destinationRef;
  if (opts.fetchScope !== undefined) body.fetchScope = opts.fetchScope;
  if (opts.forceWithLease !== undefined) body.forceWithLease = opts.forceWithLease;
  if (opts.configureUpstream !== undefined) body.configureUpstream = opts.configureUpstream;
  for (const key of opts.omit ?? []) delete body[key];
  return body;
};

const plan = (operation: string, opts: PlanOpts = {}): Step =>
  post('/api/git/network-operations', planBody(operation, opts), {}, { keep: { id: 'operationId', ...(opts.keep ?? {}) } });
const execute = (): Step => post('/api/git/network-operations/{{id}}/execute', {});
const readOp = (id = '{{id}}'): Step => get(`/api/git/network-operations/${id}`);
const cancel = (id = '{{id}}', body: Json = {}): Step => post(`/api/git/network-operations/${id}/cancel`, body);

const fetchPlan = (opts: PlanOpts = {}): Step => plan('fetch', {
  sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', ...opts,
});
const pullPlan = (opts: PlanOpts = {}): Step => plan('pull', {
  sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', ...opts,
});
const pushPlan = (opts: PlanOpts = {}): Step => plan('push', {
  sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', ...opts,
});
const deletePlan = (opts: PlanOpts = {}): Step => plan('delete-remote-branch', {
  destinationRef: 'refs/heads/extra', ...opts,
});

const remoteHost = '73e6e998e678c7ee7a5c894fa55b2d38db596007';
const wrongSha = '0000000000000000000000000000000000000000';

const scenes: Scene[] = [
  {
    id: 'net_plan_invalid_bodies',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {}),
      post('/api/git/network-operations', { operation: 'nope' }),
      post('/api/git/network-operations', planBody('fetch', { omit: ['sourceRef'] })),
      post('/api/git/network-operations', planBody('fetch', { omit: ['destinationRef'] })),
      post('/api/git/network-operations', planBody('push', { sourceRef: 'refs/heads/main' })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' as string, configureUpstream: true })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', forceWithLease: { expectedRemoteSha: remoteHost } })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/remotes/origin/main' })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', fetchScope: 'remote' })),
      post('/api/git/network-operations', planBody('delete-remote-branch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/extra' })),
      post('/api/git/network-operations', planBody('push', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'anonymous' })),
      post('/api/git/network-operations', planBody('delete-remote-branch', { destinationRef: 'refs/heads/extra', transportMode: 'anonymous' })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'anonymous' })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'managed' })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', bindingRevision: -1 })),
      post('/api/git/network-operations', planBody('fetch', { directory: '' })),
      post('/api/git/network-operations', planBody('fetch', { remote: { name: '-x', endpoint: origin.endpoint } })),
      post('/api/git/network-operations', planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', configureUpstream: false })),
      post('/api/git/network-operations', planBody('push', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', configureUpstream: true, forceWithLease: { expectedRemoteSha: remoteHost } })),
    ],
  },
  {
    id: 'net_plan_authority_errors',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan({ repositoryId: 'repo_wrong' }),
      fetchPlan({ bindingRevision: 1 }),
      fetchPlan({ configRevision: 'wrong' }),
      fetchPlan({ remote: { name: 'nope', endpoint: origin.endpoint } }),
      fetchPlan({ remote: { name: 'origin', endpoint: { displayUrl: 'http://127.0.0.1:1/x.git', fingerprint: '{{fp}}' } } }),
      fetchPlan({ remote: { name: 'origin', endpoint: { displayUrl: '{{url}}', fingerprint: 'wrong' } } }),
      pullPlan({ sourceRef: 'refs/heads/feature', destinationRef: 'refs/heads/feature' }),
      pullPlan({ sourceRef: 'refs/heads/feature', destinationRef: 'refs/heads/main' }),
      pushPlan({ sourceRef: 'refs/tags/v1' }),
      plan('delete-remote-branch', { destinationRef: 'refs/heads/main' }),
    ],
  },
  {
    id: 'net_fetch_ref',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      fetchPlan(),
      execute(),
      readOp(),
      sh('git rev-parse refs/remotes/origin/main && git log --oneline -1 origin/main'),
    ],
  },
  {
    id: 'net_fetch_remote_scope',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      plan('fetch', { fetchScope: 'remote', omit: ['sourceRef', 'destinationRef'] }),
      execute(),
      readOp(),
      sh('git rev-parse refs/remotes/origin/main && git log --oneline -1 refs/remotes/origin/feature'),
    ],
  },
  {
    id: 'net_fetch_missing_ref',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan({ sourceRef: 'refs/heads/nope', destinationRef: 'refs/remotes/origin/nope' }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_pull_fast_forward',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      pullPlan(),
      execute(),
      readOp(),
      sh('git log --oneline -1 && git status --porcelain'),
    ],
  },
  {
    id: 'net_pull_rebase',
    repo: 'net_http_diverged',
    steps: [
      ...coords(),
      pullPlan(),
      execute(),
      readOp(),
      sh('git log --oneline --decorate -3 && git status --porcelain'),
    ],
  },
  {
    id: 'net_pull_conflict',
    repo: 'net_http_conflict',
    steps: [
      ...coords(),
      pullPlan(),
      execute(),
      readOp(),
      sh('git status --porcelain && git ls-files -u'),
    ],
  },
  {
    id: 'net_pull_dirty',
    repo: 'net_http_dirty',
    steps: [
      ...coords(),
      pullPlan(),
      execute(),
      readOp(),
      sh('git status --porcelain'),
    ],
  },
  {
    id: 'net_pull_other_branch',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      pullPlan({ sourceRef: 'refs/heads/feature', destinationRef: 'refs/heads/main' }),
      execute(),
      readOp(),
      sh('git log --oneline -1'),
    ],
  },
  {
    id: 'net_pull_stale_head',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      pullPlan(),
      sh('git checkout -q -b switched'),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_pull_stale_source',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      pullPlan(),
      sh('printf "late\\n" > late.txt && git add late.txt && git commit -q -m late'),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_push_first_upstream',
    repo: 'net_http_firstpush',
    steps: [
      ...coords(),
      pushPlan({ sourceRef: 'refs/heads/topic', destinationRef: 'refs/heads/topic', configureUpstream: true }),
      execute(),
      readOp(),
      sh('git config --get branch.topic.remote; git config --get branch.topic.merge; git rev-parse refs/remotes/origin/topic; git ls-remote origin refs/heads/topic'),
    ],
  },
  {
    id: 'net_push_no_upstream',
    repo: 'net_http_firstpush',
    steps: [
      ...coords(),
      pushPlan({ sourceRef: 'refs/heads/topic', destinationRef: 'refs/heads/topic' }),
      execute(),
      readOp(),
      sh('git config --get branch.topic.remote; git rev-parse refs/remotes/origin/topic'),
    ],
  },
  {
    id: 'net_push_empty_remote',
    repo: 'net_http_emptyremote',
    steps: [
      ...coords(),
      pushPlan({ configureUpstream: true }),
      execute(),
      readOp(),
      sh('git config --get branch.main.remote; git ls-remote origin refs/heads/main'),
    ],
  },
  {
    id: 'net_push_rejected',
    repo: 'net_http_reject',
    steps: [
      ...coords(),
      pushPlan(),
      execute(),
      readOp(),
      sh('git rev-parse main && git ls-remote origin refs/heads/main'),
    ],
  },
  {
    id: 'net_push_noop',
    repo: 'net_http_plain',
    steps: [...coords(), pushPlan(), execute(), readOp()],
  },
  {
    id: 'net_push_lease_ok',
    repo: 'net_http_reject',
    steps: [
      ...coords(),
      pushPlan({ forceWithLease: { expectedRemoteSha: remoteHost } }),
      execute(),
      readOp(),
      sh('git ls-remote origin refs/heads/main && git rev-parse refs/remotes/origin/main'),
    ],
  },
  {
    id: 'net_push_lease_stale',
    repo: 'net_http_reject',
    steps: [
      ...coords(),
      pushPlan({ forceWithLease: { expectedRemoteSha: wrongSha } }),
      execute(),
      readOp(),
      sh('git ls-remote origin refs/heads/main'),
    ],
  },
  {
    id: 'net_push_tag',
    repo: 'net_http_tags',
    steps: [
      ...coords(),
      pushPlan({ sourceRef: 'refs/tags/v1', destinationRef: 'refs/tags/v1' }),
      execute(),
      readOp(),
      sh('git ls-remote origin refs/tags/v1'),
    ],
  },
  {
    id: 'net_delete_remote_branch',
    repo: 'net_http_delete',
    steps: [
      ...coords(),
      deletePlan(),
      execute(),
      readOp(),
      sh('git ls-remote origin refs/heads/extra; git show-ref refs/remotes/origin/extra || true'),
    ],
  },
  {
    id: 'net_delete_default_branch',
    repo: 'net_http_delete',
    steps: [
      ...coords(),
      deletePlan({ destinationRef: 'refs/heads/main' }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_delete_missing_branch',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      deletePlan({ destinationRef: 'refs/heads/nope' }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_multi_remotes',
    repo: 'net_http_multi',
    steps: [
      ...coords({ url1: 'remotes.1.fetch.displayUrl', fp1: 'remotes.1.fetch.fingerprint' }),
      plan('fetch', { remote: upstream, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/upstream/main' }),
      execute(),
      readOp(),
      fetchPlan({ remote: { name: 'missing', endpoint: origin.endpoint } }),
    ],
  },
  {
    id: 'net_cancel_planned',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      cancel(),
      readOp(),
      cancel(),
      readOp(),
    ],
  },
  {
    id: 'net_cancel_invalid_body',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      cancel('{{id}}', { retry: true }),
      readOp(),
      cancel(),
      readOp(),
    ],
  },
  {
    id: 'net_execute_after_cancel',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      cancel(),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_execute_twice',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      execute(),
      execute(),
      readOp(),
      cancel(),
    ],
  },
  {
    id: 'net_invalid_request_errors',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/network-operations/{{id}}/execute', { extra: true }),
      get('/api/git/network-operations/bad.id'),
      post('/api/git/network-operations/bad.id/execute', {}),
      post('/api/git/network-operations/bad.id/cancel', {}),
      get('/api/git/network-operations/missing_id'),
      post('/api/git/network-operations/missing_id/execute', {}),
      post('/api/git/network-operations/missing_id/cancel', {}),
      post('/api/git/network-operations/', {}),
    ],
  },
  {
    id: 'net_stale_repository_config',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      sh('git remote add changed http://127.0.0.1:1/changed.git'),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_stale_source_sha',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      pushPlan(),
      sh('printf "new\\n" > new.txt && git add new.txt && git commit -q -m new'),
      execute(),
      readOp(),
      sh('git ls-remote origin refs/heads/main'),
    ],
  },
  {
    id: 'net_stale_remote_url',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      fetchPlan(),
      sh('git remote set-url origin http://127.0.0.1:1/other.git'),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_remote_unreachable',
    repo: 'net_closed',
    steps: [
      ...coords(),
      fetchPlan(),
      execute(),
      readOp(),
      pushPlan({ sourceRef: 'refs/heads/feature', destinationRef: 'refs/heads/feature' }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_remote_basic_auth',
    repo: 'net_http_auth',
    steps: [
      ...coords(),
      fetchPlan(),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_remote_with_credentials',
    repo: 'net_http_credentials',
    steps: [
      ...coords(),
      fetchPlan(),
      pushPlan(),
    ],
  },
  {
    id: 'net_remote_ssh_invalid',
    repo: 'net_ssh_invalid',
    steps: [
      ...coords({ url1: 'remotes.1.fetch.displayUrl', fp1: 'remotes.1.fetch.fingerprint' }),
      get('/api/source-control/repository-context', { directory: '{{repo}}' }),
      fetchPlan({ remote: { name: 'origin', endpoint: { displayUrl: '{{url1}}', fingerprint: '{{fp1}}' } } }),
      fetchPlan({ remote: { name: 'loopback', endpoint: origin.endpoint } }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_https_closed',
    repo: 'net_https_closed',
    steps: [
      ...coords(),
      fetchPlan(),
      execute(),
      readOp(),
      pushPlan({ sourceRef: 'refs/heads/feature', destinationRef: 'refs/heads/feature' }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_no_remote',
    repo: 'net_no_remote',
    steps: [
      ...coords(),
      get('/api/source-control/repository-context', { directory: '{{repo}}' }),
      fetchPlan({ remote: { name: 'origin', endpoint: { displayUrl: 'http://127.0.0.1:1/x.git', fingerprint: 'x' } } }),
      pushPlan({ remote: { name: 'origin', endpoint: { displayUrl: 'http://127.0.0.1:1/x.git', fingerprint: 'x' } } }),
    ],
  },
  {
    id: 'net_local_only_remotes',
    repo: 'net_local_only',
    steps: [
      ...coords(),
      get('/api/source-control/repository-context', { directory: '{{repo}}' }),
      fetchPlan({ remote: { name: 'origin', endpoint: { displayUrl: 'http://127.0.0.1:1/x.git', fingerprint: 'x' } } }),
      pushPlan({ remote: { name: 'origin', endpoint: { displayUrl: 'http://127.0.0.1:1/x.git', fingerprint: 'x' } } }),
    ],
  },
  {
    id: 'net_contributor_ordinary',
    repo: 'net_http_plain',
    steps: [
      get('/api/git/contributor-destinations', { directory: '{{repo}}' }),
      get('/api/git/contributor-destinations'),
      get('/api/git/contributor-destinations', { directory: '' }),
    ],
  },
  {
    id: 'net_contributor_ordinary_nonrepo',
    repo: 'folder',
    open: false,
    steps: [
      get('/api/git/contributor-destinations', { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_contributor_post',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/contributor-destinations', {}),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        provenanceRevision: 1, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
        transportMode: 'managed',
      }),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        provenanceRevision: 1, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
        transportMode: 'system',
      }),
    ],
  },
  {
    id: 'net_managed_ssh',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/managed-ssh-credentials', {}),
      post('/api/git/managed-ssh-credentials', { operation: 'nope' }),
      post('/api/git/managed-ssh-credentials', { operation: 'inventory', passphrase: 'x' }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover', passphrase: null }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover', passphrase: 'line\nbreak' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: false, candidateId: 'ssh_candidate_a', expectedFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: 'bad id', expectedFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: 'ssh_candidate_a', expectedFingerprint: 'bad' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: 'missing_candidate', expectedFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
      post('/api/git/managed-ssh-credentials', { operation: 'inventory' }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: 'missing_candidate', expectedFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
    ],
  },
  {
    id: 'net_managed_ssh_keys_unavailable',
    repo: 'net_ssh_keys',
    steps: [
      post('/api/git/managed-ssh-credentials', { operation: 'discover' }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover', passphrase: 'wrong-pass' }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover', passphrase: 'wrong-pass\nx' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: 'ssh_candidate_missing', expectedFingerprint: 'SHA256:2wyHu87BGEdlkrLi1GiVnA1mNm0ZOWcbAFK3uwExs5c' }),
      post('/api/git/managed-ssh-credentials', { operation: 'inventory' }),
    ],
  },
  {
    id: 'net_managed_ssh_saved',
    repo: 'net_ssh_saved',
    steps: [
      post('/api/git/managed-ssh-credentials', { operation: 'inventory' }),
      post('/api/git/managed-ssh-credentials', { operation: 'discover' }),
    ],
  },
  {
    id: 'net_repository_credential_denied',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/repository-credential', {}),
      post('/api/git/repository-credential', { cwd: '{{repo}}', query: 'protocol=https\nhost=example.invalid\npath=org/repo\n\n' }),
      post('/api/git/repository-credential', {}, {}, { headers: { authorization: 'Bearer wrong' } }),
      post('/api/git/repository-credential', 'not-an-object' as unknown as Json),
    ],
  },
  {
    id: 'net_legacy_routes',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/pull', {}, { directory: '{{repo}}' }),
      post('/api/git/push', {}, { directory: '{{repo}}' }),
      post('/api/git/fetch', {}, { directory: '{{repo}}' }),
      del('/api/git/remote-branches', { remote: 'origin', branch: 'feature' }, { directory: '{{repo}}' }),
      post('/api/git/pull', {}, {}),
      post('/api/git/push', {}, { directory: '' }),
      del('/api/git/remote-branches', {}, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_legacy_routes_nonrepo',
    repo: 'folder',
    open: false,
    steps: [
      post('/api/git/pull', {}, { directory: '{{repo}}' }),
      post('/api/git/push', {}, { directory: '{{repo}}' }),
      post('/api/git/fetch', {}, { directory: '{{repo}}' }),
      del('/api/git/remote-branches', { remote: 'origin', branch: 'main' }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref',
    repo: 'net_http_updated',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature', force: true }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/heads/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/HEAD' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/nope/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'not-a-branch' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', {}, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: '' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 5 }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '' }),
      sh('git rev-parse refs/remotes/origin/feature'),
    ],
  },
  {
    id: 'net_refresh_remote_ref_plain',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature', force: true }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_failures',
    repo: 'net_closed',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main', force: true }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_nonrepo',
    repo: 'folder',
    open: false,
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_auth',
    repo: 'net_http_auth',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
    ],
  },
];

export const canon: Canon = {
  'POST /api/git/network-operations': {
    repo: 'net_http_plain',
    before: coords(),
    body: planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' }),
  },
  'GET /api/git/network-operations/{}': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
  },
  'POST /api/git/network-operations/{}/execute': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
    body: {},
  },
  'POST /api/git/network-operations/{}/cancel': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
    body: {},
  },
  'POST /api/git/pull': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'POST /api/git/push': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'POST /api/git/fetch': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'DELETE /api/git/remote-branches': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: { remote: 'origin', branch: 'feature' } },
  'GET /api/git/contributor-destinations': { repo: 'net_http_plain', query: { directory: '{{repo}}' } },
  'POST /api/git/contributor-destinations': { repo: 'net_http_plain', body: {} },
  'POST /api/git/managed-ssh-credentials': { repo: 'net_http_plain', body: { operation: 'inventory' } },
  'POST /api/git/repository-credential': { repo: 'net_http_plain', body: {} },
  'POST /api/git/refresh-remote-ref': {
    repo: 'net_http_updated', query: { directory: '{{repo}}' }, body: { ref: 'refs/remotes/origin/feature' },
  },
};

export { scenes };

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
    id: 'net_contributor_ready',
    repo: 'net_contributor_ready',
    steps: [
      get('/api/git/contributor-destinations', { directory: '{{repo}}' }),
      ...coords(),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: 'repo_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', bindingRevision: 1, configRevision: '{{cfg}}',
        provenanceRevision: 1, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
        transportMode: 'managed',
      }),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: 'repo_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', bindingRevision: 1, configRevision: '{{cfg}}',
        provenanceRevision: 2, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
        transportMode: 'system',
      }),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: 'repo_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', bindingRevision: 1, configRevision: '{{cfg}}',
        provenanceRevision: 2, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
        transportMode: 'managed',
      }),
      post('/api/git/contributor-destinations', {
        directory: '{{repo}}', repositoryId: 'repo_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', bindingRevision: 1, configRevision: '{{cfg}}',
        provenanceRevision: 2, remote: { name: 'origin', endpoint: { displayUrl: '{{url}}', fingerprint: '{{fp}}' } },
        sourceRef: 'refs/heads/main', destinationRef: 'bad', transportMode: 'managed',
      }),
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
    id: 'net_ssh_import',
    repo: 'net_ssh_import',
    steps: [
      post('/api/git/managed-ssh-credentials', { operation: 'discover' }, {}, { keep: { cid: 'candidates.0.candidateId', cfp: 'candidates.0.fingerprint' } }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: '{{cid}}', expectedFingerprint: '{{cfp}}' }),
      post('/api/git/managed-ssh-credentials', { operation: 'inventory' }),
      post('/api/git/managed-ssh-credentials', { operation: 'import', confirmed: true, candidateId: '{{cid}}', expectedFingerprint: '{{cfp}}' }),
    ],
  },
  {
    id: 'net_repository_credential_secret',
    repo: 'net_repo_credential',
    steps: [
      get('/api/git/current-identity', { directory: '{{root}}/secretrepo' }, { keep: { secret: 'userName' } }),
      post('/api/git/repository-credential', {
        cwd: '{{repo}}', query: 'protocol=https\nhost=example.invalid\npath=org/repo.git\n\n',
      }, {}, { headers: { authorization: 'Bearer {{secret}}' } }),
      post('/api/git/repository-credential', {
        cwd: '{{repo}}', query: 'protocol=http\nhost=example.invalid\npath=org/repo.git\n\n',
      }, {}, { headers: { authorization: 'Bearer {{secret}}' } }),
      post('/api/git/repository-credential', {
        cwd: '', query: 'protocol=https\nhost=example.invalid\npath=org/repo.git\n\n',
      }, {}, { headers: { authorization: 'Bearer {{secret}}' } }),
      post('/api/git/repository-credential', {
        cwd: '{{repo}}', query: 'protocol=https\nhost=example.invalid\npath=org/repo.git\n\n',
      }, {}, { headers: { authorization: 'Bearer wrong-secret' } }),
    ],
  },
  {
    id: 'net_sync_fast_forward',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
        pull: { destinationRef: 'refs/heads/main' },
        push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'system' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh('git log --oneline -1 && git status --porcelain'),
    ],
  },
  {
    id: 'net_sync_conflict',
    repo: 'net_http_conflict',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
        pull: { destinationRef: 'refs/heads/main' },
        push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'system' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_clone_local',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'clone', remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned',
        transportMode: 'system', unverifiedConfirmed: true,
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh('test -d "{{root}}/cloned/.git" && git -C "{{root}}/cloned" log --oneline -1'),
    ],
  },
  {
    id: 'net_checkout_hydration',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'checkout-hydration', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0,
        configRevision: '{{cfg}}', remote: origin,
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_review_push',
    repo: 'net_review_ready',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'push', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
        remote: origin, transportMode: 'system', sourceRef: 'refs/heads/main', review: { target: 'main' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh("git ls-remote origin 'refs/for/*'"),
    ],
  },
  {
    id: 'net_cancel_during_execute',
    repo: 'net_http_slow',
    steps: [
      ...coords(),
      fetchPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.5'),
      cancel(),
      { join: 'run' },
      readOp(),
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
  'POST /api/git/contributor-destinations': {
    repo: 'net_contributor_ready',
    before: coords(),
    body: {
      directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
      provenanceRevision: 2, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
      transportMode: 'managed',
    },
  },
  'POST /api/git/managed-ssh-credentials': { repo: 'net_http_plain', body: { operation: 'inventory' } },
  'POST /api/git/repository-credential': { repo: 'net_http_plain', body: {} },
  'POST /api/git/refresh-remote-ref': {
    repo: 'net_http_updated', query: { directory: '{{repo}}' }, body: { ref: 'refs/remotes/origin/feature' },
  },
};

// What the person's own Git understands must work here too.
const coordsIn = (folder: string): Step[] => [
  get('/api/source-control/repository-context', { directory: folder }, {
    keep: { rid: 'repositoryId', cfg: 'configRevision', url: 'remotes.0.fetch.displayUrl', fp: 'remotes.0.fetch.fingerprint' },
  }),
];
const syncPlan = (directory = '{{repo}}', branch = 'main', extra: Record<string, Json> = {}): Step => post('/api/git/network-operations', {
  operation: 'sync', directory, repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
  fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
  pull: { destinationRef: `refs/heads/${branch}` },
  push: { remote: origin, sourceRef: `refs/heads/${branch}`, destinationRef: `refs/heads/${branch}`, transportMode: 'system', ...extra },
}, {}, { keep: { id: 'operationId' } });
const pushSide = { name: 'origin', endpoint: { displayUrl: '{{purl}}', fingerprint: '{{pfp}}' } };
const wt = '{{repo}}/wt';
const look = sh('git log --oneline --decorate -4; git status --porcelain; git for-each-ref');

scenes.push(
  {
    id: 'net_linked_worktree',
    repo: 'net_http_diverged',
    steps: [
      sh('git worktree add -q -b side wt && cd wt && echo side > side.txt && git add side.txt && git commit -qm side'),
      ...coordsIn(wt),
      fetchPlan({ directory: wt }), execute(), readOp(),
      pushPlan({ directory: wt, sourceRef: 'refs/heads/side', destinationRef: 'refs/heads/side', configureUpstream: true }), execute(), readOp(),
      pullPlan({ directory: wt, destinationRef: 'refs/heads/side' }), execute(), readOp(),
      syncPlan(wt, 'side'), execute(), readOp(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/main' }, { directory: wt }),
      sh('cd wt && git log --oneline --decorate -4; git status --porcelain; git config --list --local | grep branch'),
    ],
  },
  {
    id: 'net_detached_head',
    repo: 'net_http_updated',
    steps: [
      sh('git checkout -q --detach'),
      ...coords(), fetchPlan(), execute(), pushPlan(), execute(), pullPlan(), syncPlan(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_more_settings',
    repo: 'net_http_diverged',
    steps: [
      sh('git config core.quotepath false; git config core.autocrlf input; git config http.postBuffer 1048576; git config pull.rebase false; git config remote.origin.prune true; git config remote.origin.tagOpt --tags; git config user.useConfigOnly true; git config commit.gpgsign false'),
      ...coords(), fetchPlan(), execute(), pullPlan(), execute(), readOp(), pushPlan(), execute(), look,
    ],
  },
  {
    id: 'net_push_address',
    repo: 'net_http_updated',
    steps: [
      sh('git config remote.origin.pushurl "$(git remote get-url origin | sed s/127.0.0.1/localhost/)"; echo more > more.txt; git add more.txt; git commit -qm more'),
      ...coords({ purl: 'remotes.0.push.displayUrl', pfp: 'remotes.0.push.fingerprint' }),
      fetchPlan(), execute(), pushPlan(), pushPlan({ remote: pushSide, destinationRef: 'refs/heads/more' }), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_rewritten_address',
    repo: 'net_http_updated',
    steps: [
      sh('url=$(git remote get-url origin); git config "url.${url%remote.git}.insteadOf" short:; git remote set-url origin short:remote.git'),
      ...coords(), fetchPlan(), execute(), readOp(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_password_helper',
    repo: 'net_http_auth',
    steps: [
      sh('git config credential.helper \'!f() { test "$1" = get && printf "username=parity\\npassword=secret\\n"; }; f\''),
      ...coords(), fetchPlan(), execute(), readOp(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/main' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_push_hook',
    repo: 'net_http_updated',
    steps: [
      sh('printf "#!/bin/sh\\necho remote: error: hook said no >&2\\nexit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'),
      ...coords(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(),
      sh('printf "#!/bin/sh\\necho plain words >&2\\nexit 1\\n" > .git/hooks/pre-push'),
      pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_sync_own_commits',
    repo: 'net_http_diverged',
    steps: [
      sh('git config user.name Parity; git config user.email parity@example.invalid; printf "#!/bin/sh\\necho ran >> ../hook.txt\\n" > .git/hooks/post-rewrite; chmod +x .git/hooks/post-rewrite'),
      ...coords(), syncPlan(), execute(), readOp(), execute(), look, sh('git ls-remote origin; ls ..'),
    ],
  },
  {
    id: 'net_sync_without_name',
    repo: 'net_http_diverged',
    steps: [
      sh('git config --unset user.name; git config --unset user.email; git config user.useConfigOnly true'),
      ...coords(), syncPlan(), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_sync_dirty',
    repo: 'net_http_dirty',
    steps: [...coords(), syncPlan(), execute(), readOp(), look],
  },
  {
    id: 'net_sync_lease',
    repo: 'net_http_diverged',
    steps: [...coords(), syncPlan('{{repo}}', 'main', { forceWithLease: { expectedRemoteSha: wrongSha } }), execute(), readOp(), look],
  },
  {
    id: 'net_sync_push_refused',
    repo: 'net_http_diverged',
    steps: [
      sh('printf "#!/bin/sh\\nexit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'),
      ...coords(), syncPlan(), execute(), readOp(), cancel(), look,
    ],
  },
  {
    id: 'net_sync_cancel_planned',
    repo: 'net_http_ff',
    steps: [...coords(), syncPlan(), cancel(), readOp(), execute(), cancel()],
  },
  {
    id: 'net_sync_cancel_running',
    repo: 'net_http_slow',
    steps: [
      ...coords(), syncPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.5'), cancel(), { join: 'run' }, readOp(),
    ],
  },
  {
    id: 'net_execute_together',
    repo: 'net_http_slow',
    steps: [
      ...coords(), fetchPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.3'), readOp(), execute(), { join: 'run' }, readOp(),
    ],
  },
  {
    id: 'net_extra_remotes',
    repo: 'net_http_plain',
    steps: [
      sh('git remote add disk /tmp/none; git remote add file file:///tmp/none; git remote add host git@Example.invalid:Team/App.git; git remote add deep ssh://git@example.invalid:2222/team/app; git remote add port https://example.invalid:443/team/app/; git remote add query "https://example.invalid/team/app?x=1#y"'),
      ...coords(), fetchPlan(), execute(),
    ],
  },
);

// Cloning, and the content a fresh checkout still lacks.
const clone = (extra: Record<string, Json> = {}): Step => post('/api/git/network-operations', {
  operation: 'clone', remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'system', unverifiedConfirmed: true, ...extra,
}, {}, { keep: { id: 'operationId' } });
const cloneWith = (body: Record<string, Json>): Step => post('/api/git/network-operations', { operation: 'clone', ...body });
const hydrate = (): Step => post('/api/git/network-operations', {
  operation: 'checkout-hydration', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}', remote: origin,
}, {}, { keep: { id: 'operationId' } });
const lookCloned = sh('ls -A "{{root}}"; cd "{{root}}/cloned" && git status --porcelain -b && git config --list --local | sort && find . -name "*.txt" -not -path "*/.git/*" | sort && cat .git/HEAD');
const lookModules = sh('git submodule status --recursive; git status --porcelain; find . -name "*.txt" -not -path "*/.git/*" | sort; cat parts/outer/.git 2>/dev/null; git config --list --local | sort');

scenes.push(
  { id: 'net_modules_operation', repo: 'net_http_modules', steps: [...coords(), hydrate(), execute(), readOp(), lookModules, hydrate(), execute(), lookModules] },
  { id: 'net_modules_whole', repo: 'net_http_modules_whole', steps: [...coords(), hydrate(), execute(), readOp(), lookModules, hydrate(), execute(), cancel()] },
  {
    id: 'net_modules_taken', repo: 'net_http_modules_whole',
    steps: [sh('mkdir -p parts/outer; echo mine > parts/outer/mine.txt'), ...coords(), hydrate(), execute(), readOp(), sh('ls -A parts/outer; cat parts/outer/mine.txt')],
  },
  {
    id: 'net_modules_empty_folder', repo: 'net_http_modules_whole',
    steps: [sh('mkdir -p parts/outer'), ...coords(), hydrate(), execute(), lookModules],
  },
  {
    id: 'net_modules_unsafe', repo: 'net_ssh_plain',
    steps: [
      sh('printf "[submodule \\"x\\"]\\\\n\\\\tpath = x\\\\n\\\\turl = ext::sh\\\\n" > .gitmodules; git add .gitmodules; git update-index --add --cacheinfo 160000,$(git rev-parse HEAD),x; git commit -qm x'),
      ...coords(), hydrate(), execute(), readOp(),
    ],
  },
  {
    id: 'net_modules_undeclared', repo: 'net_ssh_plain',
    steps: [sh('git update-index --add --cacheinfo 160000,$(git rev-parse HEAD),x; git commit -qm x'), ...coords(), hydrate(), execute(), readOp()],
  },
  {
    id: 'net_modules_changed', repo: 'net_http_modules_whole',
    steps: [...coords(), hydrate(), sh('echo x > x.txt; git add x.txt; git commit -qm x'), execute(), readOp()],
  },
  { id: 'net_pointer_operation', repo: 'net_http_pointer', steps: [...coords(), hydrate(), execute(), readOp(), sh('git status --porcelain; cat big.bin')] },
  {
    id: 'net_pointer_pull', repo: 'net_http_pointer',
    steps: [sh('git reset -q --hard HEAD~1; git update-ref refs/remotes/origin/main HEAD'), ...coords(), pullPlan(), execute(), readOp(),
      sh('git reset -q --hard HEAD~1; git update-ref refs/remotes/origin/main HEAD'), ...coords(), syncPlan(), execute(), readOp(), look],
  },
  { id: 'net_clone_modules', repo: 'net_http_modules', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  { id: 'net_clone_modules_whole', repo: 'net_http_modules_whole', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  { id: 'net_clone_pointer', repo: 'net_http_pointer', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  {
    id: 'net_clone_refused', repo: 'net_http_plain',
    steps: [
      ...coords(), clone({ unverifiedConfirmed: false }), clone({ transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/c', transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: 'file:///tmp/x', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: '/tmp/x', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: 'http://example.invalid/a/b.git', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: 'git@example.invalid:a/b.git', destinationPath: '{{root}}/c', transportMode: 'managed' }),
      cloneWith({ remoteUrl: 'https://example.invalid/a/b.git', destinationPath: '{{root}}/c', transportMode: 'managed' }),
      cloneWith({ remoteUrl: 'https://github.com/a/b', destinationPath: '{{root}}/c', transportMode: 'managed', credentialAccount: { provider: 'github', instance: 'https://github.com', accountId: 'none' } }),
      clone({ destinationPath: '{{repo}}' }), clone({ destinationPath: '' }), clone({ destinationPath: 'relative-clone' }), clone({ remoteUrl: '' }),
      clone({ gitIdentityId: 'missing' }), clone({ gitIdentityId: '' }), clone({ extra: true }), clone({ auxiliaryGrants: 'x' }), clone({ auxiliaryGrants: [] }),
      cloneWith({ remoteUrl: 'https://gitlab.com/a/b', destinationPath: '{{root}}/c', transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: 'https://example.invalid/a/b', destinationPath: '{{root}}/c', transportMode: 'anonymous', providerAccount: { provider: 'gitlab', instance: 'https://example.invalid', accountId: 'z' } }),
      cloneWith({ remoteUrl: 'ssh://git@example.invalid/a/b', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
    ],
  },
  {
    id: 'net_clone_appeared', repo: 'net_http_plain',
    steps: [...coords(), clone(), sh('mkdir "{{root}}/cloned"; echo mine > "{{root}}/cloned/mine.txt"'), execute(), readOp(), sh('ls -A "{{root}}" "{{root}}/cloned"')],
  },
  {
    id: 'net_clone_missing_remote', repo: 'net_http_gone',
    steps: [...coords(), clone(), execute(), readOp(), clone({ destinationPath: '{{root}}/deep/er/cloned' }), execute(), sh('ls -AR "{{root}}" | grep -v git | head -20')],
  },
  { id: 'net_clone_needs_login', repo: 'net_http_auth', steps: [...coords(), clone(), execute(), readOp(), sh('ls -A "{{root}}"')] },
  { id: 'net_clone_deeper', repo: 'net_http_plain', steps: [...coords(), clone({ destinationPath: '{{root}}/deep/er/cloned' }), execute(), execute(), cancel(), sh('ls -A "{{root}}/deep/er"')] },
  {
    id: 'net_clone_empty', repo: 'net_http_plain',
    steps: [sh('rm -rf "{{root}}/remote.git"; git init -q --bare -b main "{{root}}/remote.git"'), ...coords(), clone(), execute(), readOp(), sh('ls -A "{{root}}"')],
  },
  { id: 'net_clone_cancel_planned', repo: 'net_http_plain', steps: [...coords(), clone(), cancel(), readOp(), sh('ls -A "{{root}}"')] },
  {
    id: 'net_clone_cancel_running', repo: 'net_http_slow',
    steps: [
      ...coords(), clone(), { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 1'), cancel(), { join: 'run' }, readOp(), sh('ls -A "{{root}}"'),
    ],
  },
  { id: 'net_clone_global_identity', repo: 'net_http_plain', steps: [...coords(), clone({ gitIdentityId: 'global' }), execute(), lookCloned] },
  {
    id: 'net_clone_links', repo: 'net_http_plain',
    steps: [
      sh('ln -s a.txt link; ln -s ../nowhere gone; mkdir -p d/e; printf x > d/e/run; chmod +x d/e/run; git add -A; git commit -qm links; git push -q "{{root}}/remote.git" HEAD:main'),
      ...coords(), clone(), execute(), sh('cd "{{root}}/cloned"; git status --porcelain; ls -lR . | grep -v total | cut -c1-10 | sort | uniq -c; readlink link gone'),
    ],
  },
);

export { scenes };

// A saved credential: the local remote plays a GitLab that knows one token.
const LAB_ACCOUNT = 'occred:v1:gitlab:a237ff4c-c197-4a22-a2f3-63923711e6da:r1';
const saveLogin = `origin=http://127.0.0.1:$(cat /p/http-remote.port); umask 077; cat > /p/data/source-control-auth.json <<LOGIN
{"version":2,"providers":{"gitlab":{"instances":{"$origin":{"activeCredentialId":"${LAB_ACCOUNT}","credentials":[{"credentialId":"${LAB_ACCOUNT}","revision":1,"providerUserId":"$origin#41","token":"parity-token-0001","user":{"id":41,"login":"parity","name":"Parity","email":"parity@example.invalid"},"source":"pat","scope":"","status":"valid"}],"cliDisabled":false,"cliActive":false}}}}}
LOGIN`;
// Connecting a login and binding it belong to another group of addresses, so the files are written as the old server leaves them.
const saveBinding = `/usr/bin/node - <<'BIND'
const fs = require('fs');
const file = '/p/data/source-control-bindings.json';
const text = (value) => Buffer.from(value).toString('base64url');
const origin = new URL('{{url}}').origin;
const store = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { version: 2, repositories: {} };
const end = { displayUrl: '{{url}}', fingerprint: '{{fp}}' };
const credentialId = ['ocgit:v2:https:gitlab', text(origin), text('${LAB_ACCOUNT}'), 1, text(origin + '#41')].join(':');
store.repositories['{{rid}}'] = { revision: 1, binding: { providers: [], auxiliary: [], state: 'bound', configRevision: '{{cfg}}',
  remotes: [{ name: 'REMOTE', fetch: end, push: end, mode: 'managed', readiness: 'ready', credentialId }], repositoryId: '{{rid}}', revision: 1 } };
fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\\n', { mode: 0o600 });
BIND`;
const lab = (remote = 'origin'): Step[] => [
  ...coords(),
  sh(saveLogin),
  sh(saveBinding.replace('REMOTE', remote)),
];
const labPlan = (operation: string, extra: Record<string, Json>): Step => post('/api/git/network-operations', {
  operation, directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed', ...extra,
}, {}, { keep: { id: 'operationId' } });
const labFetch = labPlan('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' });
const labPull = labPlan('pull', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main' });
const labPush = (extra: Record<string, Json> = {}): Step => labPlan('push', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', ...extra });
const labSync = post('/api/git/network-operations', {
  operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
  fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'managed' },
  pull: { destinationRef: 'refs/heads/main' },
  push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'managed' },
}, {}, { keep: { id: 'operationId' } });
// A checkout of someone else's branch, known as such since its pull request was opened here.
const saveFork = (revision = 1, folder = '{{repo}}') => sh(`/usr/bin/node - <<'FORK'
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const git = (...args) => execFileSync('git', ['-C', '${folder}', ...args], { encoding: 'utf8' }).trim();
const gitDirectory = fs.realpathSync(git('rev-parse', '--absolute-git-dir'));
const stat = fs.statSync(gitDirectory);
const worktreeId = 'worktree_' + crypto.createHash('sha256').update(['{{rid}}', gitDirectory, stat.dev, stat.ino].join(String.fromCharCode(0))).digest('base64url');
const provenance = { kind: 'contributor-fork', remoteName: 'origin', endpointFingerprint: '{{fp}}', sourceSha: git('rev-parse', 'HEAD'), sourceRef: 'refs/heads/main',
  sourceProjectId: 'project-source', targetProjectId: 'project-target', provider: 'gitlab', instance: new URL('{{url}}').origin, accountId: '${LAB_ACCOUNT}',
  bindingRevision: 1, primaryRemote: 'origin', projectId: 'project-one', setupCommand: '' };
const record = { worktreeId, repositoryId: '{{rid}}', revision: ${revision}, gitDirectory, provenance };
fs.writeFileSync('/p/data/git-contributor-provenance.json', JSON.stringify({ version: 1, records: [record] }, null, 2) + String.fromCharCode(10), { mode: 0o600 });
FORK`);
const forgetFork = sh('rm -f /p/data/git-contributor-provenance.json');
const pick = (destinationRef = 'refs/heads/topic', directory = '{{repo}}'): Step => post('/api/git/contributor-destinations', {
  directory, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', provenanceRevision: 1, remote: origin,
  sourceRef: 'refs/heads/main', destinationRef, transportMode: 'managed',
}, {}, { keep: { pick: 'selectionId' } });
const ahead = sh('echo mine > mine.txt; git add mine.txt; git commit -qm mine');
const behind = sh('git clone -q "{{root}}/remote.git" "{{root}}/other" && cd "{{root}}/other" && echo theirs > theirs.txt && git add theirs.txt && git commit -qm theirs && git push -q origin HEAD:main; cd "{{root}}" && rm -rf other');
const pointer = sh('printf "version https://git-lfs.github.com/spec/v1\\noid sha256:%064d\\nsize 12\\n" 7 > big.bin; git add big.bin; git commit -qm pointer');
const labScene = (id: string, ...steps: Step[]): Scene => ({ id: `net_lab_${id}`, repo: 'net_http_auth', steps: [...lab(), ...steps, look] });
scenes.push(
  labScene('fetch', behind, labFetch, execute(), readOp()),
  labScene('fetch_whole', behind, labPlan('fetch', { fetchScope: 'remote' }), execute()),
  labScene('pull', ahead, behind, labPull, execute(), readOp()),
  labScene('pull_conflict', sh('echo a > same.txt; git add same.txt; git commit -qm a'), sh('git clone -q "{{root}}/remote.git" "{{root}}/other" && cd "{{root}}/other" && echo b > same.txt && git add same.txt && git commit -qm b && git push -q origin HEAD:main; cd "{{root}}" && rm -rf other'), labPull, execute()),
  labScene('push', ahead, labPush(), execute(), readOp()),
  labScene('push_upstream', sh('git checkout -qb topic'), ahead, labPlan('push', { sourceRef: 'refs/heads/topic', destinationRef: 'refs/heads/topic', configureUpstream: true }), execute(), sh('git config --list --local | sort')),
  labScene('push_behind', ahead, behind, labPush(), execute()),
  labScene('push_lease', ahead, behind, labPush({ forceWithLease: { expectedRemoteSha: wrongSha } }), execute()),
  labScene('push_pointer', pointer, labPush(), execute(), readOp()),
  labScene('push_pointer_gone', pointer, sh('git rm -q big.bin; git commit -qm gone'), labPush(), execute()),
  labScene('delete', sh('git push -q "{{root}}/remote.git" HEAD:refs/heads/extra'), labPlan('delete-remote-branch', { destinationRef: 'refs/heads/extra' }), execute(), labPlan('delete-remote-branch', { destinationRef: 'refs/heads/main' }), execute()),
  labScene('sync', ahead, behind, labSync, execute(), readOp()),
  labScene('sync_pointer', pointer, labSync, execute(), readOp()),
  labScene('rewrites', sh('git config url.http://127.0.0.1:1/.insteadOf http://nowhere/'), labFetch, execute()),
  labScene('hooks', ahead, sh('printf "#!/bin/sh\\necho ran >> hook.log; exit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'), labPush(), execute(), sh('cat hook.log 2>&1')),
  labScene('forgotten', labFetch, sh('rm /p/data/source-control-auth.json'), execute(), labFetch),
  labScene('mode', fetchPlan({ bindingRevision: 1 }), labPlan('fetch', { transportMode: 'anonymous', sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' })),
  labScene('worktree', behind, sh('git worktree add -q wt -b side'),
    post('/api/git/network-operations', { operation: 'fetch', directory: wt, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed', sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' }, {}, { keep: { id: 'operationId' } }), execute()),
  labScene('refresh', behind, post('/api/git/remote-refresh', { directory: '{{repo}}' }), post('/api/git/fetch', {}, { directory: '{{repo}}' }), post('/api/git/push', {}, { directory: '{{repo}}' })),
  labScene('clone', cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'managed', credentialAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT } }), sh('true')),
  labScene('clone_run', { ...cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'managed', credentialAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT }, providerAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT } }), keep: { id: 'operationId' } }, execute(), readOp(), lookCloned),
  labScene('unused_login', labFetch, sh('sleep 0.1'), cancel(), execute()),
);

const forkScene = (id: string, ...steps: Step[]): Scene => labScene(`fork_${id}`, ahead, saveFork(), ...steps, forgetFork);
const forkPush = (extra: Record<string, Json> = {}): Step => labPush({ destinationRef: 'refs/heads/topic', destinationSelectionId: '{{pick}}', ...extra });
scenes.push(
  forkScene('offers', get('/api/git/contributor-destinations', { directory: '{{repo}}' })),
  forkScene('push', pick(), forkPush(), execute(), readOp(), forkPush()),
  forkScene('push_elsewhere', pick(), forkPush({ destinationRef: 'refs/heads/other' }), forkPush({ destinationSelectionId: 'git_destination_none' }), forkPush({ destinationSelectionId: 5 }), forkPush()),
  forkScene('push_moved', pick(), ahead, sh('echo more >> mine.txt; git commit -qam more'), forkPush()),
  forkScene('pick_wrong', pick('refs/remotes/origin/topic'), pick('refs/tags/one'), labPush(), labPlan('push', { transportMode: 'system', sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic' })),
  forkScene('fetch', behind, labFetch, execute(), readOp()),
  forkScene('pull', behind, labPull, execute()),
  forkScene('changed', pick(), forkPush(), saveFork(2), execute()),
  forkScene('forgotten', pick(), forkPush(), forgetFork, execute()),
  labScene('fork_worktree', sh('git worktree add -q wt -b side'), saveFork(1, '{{repo}}/wt'), pick('refs/heads/topic', wt),
    post('/api/git/network-operations', { operation: 'push', directory: wt, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed',
      sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic', destinationSelectionId: '{{pick}}' }, {}, { keep: { id: 'operationId' } }), execute(), forgetFork),
);

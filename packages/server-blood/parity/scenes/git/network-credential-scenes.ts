import type { Scene } from '../types.ts';
import { get, post } from './steps.ts';
import { coords, origin } from './network-plans.ts';

export const networkCredentialScenes: Scene[] = [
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
];

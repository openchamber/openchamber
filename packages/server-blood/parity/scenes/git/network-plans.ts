import type { Json, Step } from '../types.ts';
import type { JsonObject } from '../play/json.ts';
import { get, post } from './steps.ts';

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
  const body: JsonObject = {};
  body.operation = operation;
  body.directory = opts.directory ?? '{{repo}}';
  body.repositoryId = opts.repositoryId ?? '{{rid}}';
  body.bindingRevision = opts.bindingRevision ?? 0;
  body.configRevision = opts.configRevision ?? '{{cfg}}';
  body.remote = opts.remote ?? origin;
  body.transportMode = opts.transportMode ?? 'system';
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

export { cancel, coords, deletePlan, execute, fetchPlan, origin, plan, planBody, pullPlan, pushPlan, readOp, remoteHost, upstream, wrongSha };

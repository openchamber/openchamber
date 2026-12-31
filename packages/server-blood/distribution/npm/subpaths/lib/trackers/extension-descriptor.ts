import { TRACKER_IDENTIFIER_KINDS, type TrackerContribution } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { extensionProviderId } from '../source-control/provider-id.js';
import { isString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/trackers/extension-descriptor.js';
import type { TrackerAuthMethod, TrackerDescriptor } from './tracker-contract.js';
export type { TrackerContribution };

type Kind = TrackerContribution['identifier'];
type Fail = (message: string) => never;
type Matcher = { host: string; path: RegExp; query: string | null };
const groups = {
  number: '\\d{1,16}',
  'key-number': '[A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16}',
  'short-code': '[A-Za-z0-9][A-Za-z0-9_-]{0,63}',
};
const compile = binding<(input: string, group: string, fail: Fail, kind: Kind) =>
  ReturnType<typeof API.compileTrackerUrlTemplate>>('spaces.trackerCompile');
const match = binding<(input: string, patterns: Matcher[], id: RegExp) => string | null>('spaces.trackerMatch');
const capabilities = binding<(source: TrackerContribution['capabilities']) =>
  TrackerDescriptor['capabilities']>('spaces.trackerCapabilities');
const failTemplate: Fail = message => { throw new Error(message); };
export const TRACKER_URL_PATTERNS_MAX = 512;
export const identifierPatternOf = (kind: Kind) => `^${groups[kind]}$`;
export const identifierOfPattern = (pattern: string) =>
  TRACKER_IDENTIFIER_KINDS.find(kind => pattern === identifierPatternOf(kind)) ?? null;
export const compileTrackerUrlTemplate: typeof API.compileTrackerUrlTemplate = (value, kind, fail = failTemplate) =>
  compile(value, groups[kind], fail, kind);
export const templateOfTrackerUrl: typeof API.templateOfTrackerUrl = ({ path, query }, kind) => {
  const segment = '/[^/]{1,256}';
  const template = path === '^/$' ? '/' : path.replace(/^\^|\(\?:\/\|\$\)$/g, '')
    .replaceAll(`${segment}(?:${segment}){0,19}`, '/{segments+}')
    .replaceAll(segment, '/{segment}').replaceAll(`/(${groups[kind]})`, '/{id}').replaceAll('\\.', '.');
  return query ? `${template}?${query.name}={id}` : template;
};
export const createDescriptorUrlMatcher: typeof API.createDescriptorUrlMatcher = descriptor => {
  const id = new RegExp(descriptor.identifierPattern);
  const patterns = descriptor.urlPatterns.map(({ host, path, query }) =>
    ({ host: host.toLowerCase(), path: new RegExp(path), query: query?.name ?? null }));
  return input => match(input, patterns, id);
};
export const buildExtensionTrackerDescriptor: typeof API.buildExtensionTrackerDescriptor = ({
  guestId, contribution, instance, instances,
}) => {
  function invalid(reason: string): never {
    throw new Error(`Tracker contribution of ${String(guestId)} is invalid: ${reason}`);
  }
  const id = extensionProviderId(guestId) || invalid('the guest id cannot name a provider');
  if (contribution?.wire !== 1) invalid('unsupported wire version');
  const { identifier, urls, auth } = contribution;
  if (!groups[identifier]) invalid(`unknown identifier shape: ${String(identifier)}`);
  if (!auth?.token && !auth?.oauth && !auth?.login) invalid('the tracker declares no way to sign in');
  if (!Array.isArray(urls?.item) || !urls.item.length || urls.item.length > 8) invalid('link templates are invalid');
  const origins = contribution.instances.kind === 'fixed' ? [contribution.instances.origin]
    : Array.from(new Set((instances ?? [instance]).filter((s): s is string => isString(s) && !!s)));
  const sites = origins.slice(0, 64).map(origin => ({ origin, host: new URL(origin).hostname.replace(/^www\./, '').toLowerCase() }));
  const templates = urls.item.map(t => compileTrackerUrlTemplate(t, identifier, invalid));
  const patterns = sites.flatMap(({ origin, host }) => templates.map(({ path, query }) =>
    Object.freeze({ host, path, ...(query && { query: Object.freeze({ ...query }) }), origin })));
  const methods: TrackerAuthMethod[] = [];
  if (auth.oauth) methods.push('oauth');
  if (auth.token) methods.push('token');
  return Object.freeze({
    id, name: contribution.label, authMethods: Object.freeze(methods),
    capabilities: capabilities(contribution.capabilities), stateFilters: Object.freeze([...contribution.stateFilters]),
    urlPatterns: Object.freeze(patterns), identifierPattern: identifierPatternOf(identifier),
  });
};

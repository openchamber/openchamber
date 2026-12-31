import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';
import { createDescriptorUrlMatcher } from './extension-descriptor.js';
import { routeError } from './route-error.js';
import type * as API from '../../../contracts/lib/trackers/extension-sites.js';
import type { StoredTracker } from './extension-accounts.js';
import type { TrackerDescriptor } from './tracker-contract.js';

type Site = { label: string; fixed: string | null; example: string; multiple: boolean; refuse: typeof routeError };
type Link = NonNullable<ReturnType<ReturnType<typeof API.createTrackerSites>['matchUrl']>>;
type Origins = Map<string, Set<string>>;
const normalize = binding<<T>(value: T) => string | null>('trackers.instance');
const current = binding<typeof API.currentTrackerAccount>('trackers.current');
const onSite = binding<typeof API.trackerAccountOnSite>('trackers.onSite');
const choose = binding<<T extends string | null = string>(site: Site, action: 'typed' | 'account' | 'oauth' | 'reconnect',
  stored: StoredTracker | null, typed: string | null | undefined, reconnect?: string) => T>('trackers.site');
const originsOf = binding<(patterns: TrackerDescriptor['urlPatterns']) => Origins>('trackers.origins');
const link = binding<(identifier: string, value: string, origins: Origins) => Link | null>('trackers.link');

export const normalizeTrackerInstance: typeof API.normalizeTrackerInstance = (value, _context) => normalize(value);
export const currentTrackerAccount: typeof API.currentTrackerAccount = stored => current(stored);
export const trackerAccountOnSite: typeof API.trackerAccountOnSite = (stored, instance) => onSite(stored, instance);
export const createTrackerSites: typeof API.createTrackerSites = ({ descriptor, contribution, label }) => {
  const { instances, capabilities } = contribution;
  const site: Site = { label, refuse: routeError, multiple: capabilities.multipleAccounts === true,
    fixed: instances.kind === 'fixed' ? instances.origin : null,
    example: ('placeholder' in instances && instances.placeholder) || 'https://example.org' };
  const identify = createDescriptorUrlMatcher(descriptor);
  const origins = originsOf(descriptor.urlPatterns);
  const identifierPattern = new RegExp(descriptor.identifierPattern);
  const matchUrl = (value: string) => {
    const identifier = identify(value);
    return identifier ? link(identifier, value, origins) : null;
  };
  return {
    siteArg: instance => choose<string | null>(site, 'typed', null, instance),
    accountInstanceFor: (stored, typed) => choose(site, 'account', stored, typed),
    oauthInstanceFor: (stored, typed) => choose(site, 'oauth', stored, typed),
    reconnectInstance: (stored, reconnect, typed) => reconnect === null ? null : choose<string | null>(site, 'reconnect', stored, typed, reconnect),
    matchUrl,
    identifierPattern,
    directIdentifierOf(query, instance = null) {
      const text = isString(query) ? query.trim() : '';
      const linked = text ? matchUrl(text) : null;
      if (linked) return { identifier: linked.identifier, linked: true, instance: linked.instance };
      return identifierPattern.test(text) ? { identifier: text.toUpperCase(), linked: false, instance } : null;
    },
  };
};

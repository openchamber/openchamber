import { z } from 'zod';

import { createDescriptorUrlMatcher } from './extension-descriptor.js';
import { routeError } from './route-error.js';
import type { StoredTracker } from './extension-accounts.js';
import type { TrackerContribution } from './extension-descriptor.js';
import type { TrackerDescriptor } from './tracker-contract.js';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const isText = (value: unknown): value is string => typeof value === 'string';
const isPrimitiveText = (value: unknown): value is string => String(value) === value;

const trackerInstanceSchema = z.unknown().transform((value) => {
  if (!isPrimitiveText(value)) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) return null;
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return url.origin;
  return null;
});
export const normalizeTrackerInstance = trackerInstanceSchema.parse;

export const currentTrackerAccount = (stored: StoredTracker | null) => {
  if (!stored) return null;
  const active = stored.accounts.find((account) => account.key === stored.activeAccountId && account.status === 'valid');
  return active ?? stored.accounts.find((account) => account.status === 'valid') ?? null;
};

export const trackerAccountOnSite = (stored: StoredTracker | null, instance: string | null | undefined) => {
  if (!stored) return null;
  const active = currentTrackerAccount(stored);
  if (!instance || active?.instance === instance) return active;
  return stored.accounts.find((account) => account.instance === instance && account.status === 'valid') ?? null;
};

export const createTrackerSites = ({ descriptor, contribution, label }: { descriptor: TrackerDescriptor; contribution: TrackerContribution; label: string }) => {
  const fixedOrigin = contribution.instances.kind === 'fixed' ? contribution.instances.origin : null;
  const example = ('placeholder' in contribution.instances && contribution.instances.placeholder) || 'https://example.org';

  const typedInstance = (typed: string | undefined) => {
    if (!isText(typed) || !typed.trim()) return null;
    const origin = normalizeTrackerInstance(typed.trim());
    if (!origin) throw routeError(400, 'INSTANCE_INVALID', `${label} needs an https origin, like ${example}.`);
    return origin;
  };
  const siteArg = (instance: string | null | undefined) => typedInstance(instance ?? undefined);
  const instanceRequired = () => routeError(400, 'INSTANCE_REQUIRED', `Enter the server address as an https origin, like ${example}.`);
  const instanceMismatch = (site: string, typed: string | null) => routeError(409, 'INSTANCE_MISMATCH', `The connected accounts live on ${site}; disconnect them before connecting to ${typed}.`);

  const accountInstanceFor = (stored: StoredTracker | null, typed: string | undefined) => {
    if (fixedOrigin) return fixedOrigin;
    const typedOrigin = typedInstance(typed);
    const accountInstances = [...new Set((stored?.accounts ?? []).map((account) => account.instance))];
    if (accountInstances.length > 0 && contribution.capabilities.multipleAccounts !== true) {
      const [single] = accountInstances;
      if (single !== undefined && typedOrigin && typedOrigin !== single) throw instanceMismatch(single, typedOrigin);
      if (single !== undefined) return single;
    }
    if (typedOrigin) return typedOrigin;
    const known = accountInstances.length > 0 ? accountInstances : (stored?.client ? [stored.client.instance] : []);
    const [only] = known;
    if (known.length === 1 && only !== undefined) return only;
    const active = currentTrackerAccount(stored);
    if (active) return active.instance;
    throw instanceRequired();
  };

  const oauthInstanceFor = (stored: StoredTracker | null, typed: string | undefined) => {
    if (fixedOrigin) return fixedOrigin;
    const typedOrigin = typedInstance(typed);
    const accountSite = stored?.accounts.find((account) => account.credential.kind === 'oauth')?.instance ?? null;
    const accountSites = new Set((stored?.accounts ?? []).map((account) => account.instance));
    const clientSite = stored?.client?.instance ?? null;
    if (accountSite) {
      if (typedOrigin && typedOrigin !== accountSite) throw instanceMismatch(accountSite, typedOrigin);
      return accountSite;
    }
    if (accountSites.size === 1) {
      const [site] = accountSites;
      if (site !== undefined) {
        if (typedOrigin && typedOrigin !== site) throw instanceMismatch(site, typedOrigin);
        return site;
      }
    }
    if (typedOrigin) return typedOrigin;
    if (clientSite) return clientSite;
    throw instanceRequired();
  };

  const reconnectInstance = (stored: StoredTracker | null, reconnect: string | null, typed: string | undefined) => {
    if (reconnect === null) return null;
    const site = stored?.accounts.find((account) => account.key === reconnect)?.instance ?? null;
    if (site === null) return null;
    const typedOrigin = fixedOrigin ? null : typedInstance(typed);
    if (typedOrigin && typedOrigin !== site) throw instanceMismatch(site, typedOrigin);
    return site;
  };

  const descriptorMatcher = createDescriptorUrlMatcher(descriptor);
  const originsByHost = new Map<string, Set<string>>();
  for (const pattern of descriptor.urlPatterns) {
    if (!pattern.origin) continue;
    const host = pattern.host.toLowerCase();
    const sites = originsByHost.get(host) ?? new Set<string>();
    sites.add(pattern.origin);
    originsByHost.set(host, sites);
  }
  const verifiedOriginOf = (url: URL) => {
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (originsByHost.size === 0) return url.origin;
    const sites = originsByHost.get(host);
    if (!sites || sites.size === 0) return null;
    if (sites.has(url.origin)) return url.origin;
    return sites.size === 1 ? [...sites][0] ?? null : null;
  };
  const matchUrl = (value: string) => {
    const identifier = descriptorMatcher(value);
    if (!identifier || !isText(value) || !URL.canParse(value.trim())) return null;
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const instance = verifiedOriginOf(url);
    return instance ? { identifier, instance } : null;
  };
  const identifierPattern = new RegExp(descriptor.identifierPattern);
  const directIdentifierOf = (query: string | undefined, instance: string | null = null) => {
    const text = isText(query) ? query.trim() : '';
    if (!text) return null;
    const linked = matchUrl(text);
    if (linked) return { identifier: linked.identifier, linked: true, instance: linked.instance };
    return identifierPattern.test(text) ? { identifier: text.toUpperCase(), linked: false, instance } : null;
  };

  return { siteArg, accountInstanceFor, oauthInstanceFor, reconnectInstance, matchUrl, identifierPattern, directIdentifierOf };
};

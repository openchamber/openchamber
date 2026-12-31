import { resolveIntegrationApi, serviceProvides } from '@openchamber/sdk';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/guests/grant-scope.js';
import type { CapabilityScope } from './persist.js';

type Guest = Parameters<typeof API.guestGrantScope>[0];
type Service = NonNullable<CapabilityScope['service']>;
type Endpoint = NonNullable<Service['notifications']>;
const unique = (items: readonly string[] = []) => Array.from(new Set(items)).sort();
const endpoint = (input: Endpoint): Endpoint => input.kind === 'fixed' ? { kind: 'fixed', origin: input.origin } : { kind: 'user' };
const oauth = ({ authorizeUrl, tokenUrl }: NonNullable<CapabilityScope['oauth']>) => ({ authorizeUrl, tokenUrl });

function serviceScope(guest: Guest, service: NonNullable<Guest['service']>): Service {
  const permissions = service.permissions;
  const result: Service = { exec: unique(permissions?.exec), sockets: unique(permissions?.sockets?.map(socket => socket.id)) };
  if (serviceProvides(service, 'source-control') && guest.sourceControl) {
    const { defaultInstances, custom } = guest.sourceControl.instances;
    result.sourceControl = { defaultInstances: unique(defaultInstances), custom };
  }
  if (guest.sessionEvents) result.sessionEvents = { events: unique(guest.sessionEvents.events), content: guest.sessionEvents.content === true };
  if (serviceProvides(service, 'notifications') && guest.notifications) result.notifications = endpoint(guest.notifications.instances);
  if (serviceProvides(service, 'tracker') && guest.tracker) {
    const { instances, auth, urls } = guest.tracker;
    result.tracker = { instances: endpoint(instances), oauth: auth.oauth ? oauth(auth.oauth) : null, urls: unique(urls.item) };
  }
  if (serviceProvides(service, 'quota') && guest.quota) result.quota = { providers: unique(guest.quota.providers) };
  if (service.keepRunning) result.keepRunning = true;
  if (service.schedule) result.schedule = unique(service.schedule.map(({ id, cron, timezone }) => `${id} ${cron} ${timezone ?? ''}`.trim()));
  if (guest.mentions) result.mentions = true;
  if (guest.sessionControl) result.sessionControl = { content: guest.sessionControl.content === true };
  return result;
}
function linkScope(urls: NonNullable<Guest['links']>['urls']) {
  return { origin: urls?.origin ?? null, identifier: urls?.identifier ?? null, urls: unique(urls?.item) };
}
export function guestGrantScope(guest: Guest): CapabilityScope {
  const result: CapabilityScope = {};
  for (const key of ['filesystem', 'origins', 'urlSchemes'] as const) {
    const entries = guest[key];
    if (Array.isArray(entries) && entries.length) result[key] = unique(entries);
  }
  if (guest.integration) {
    const api = resolveIntegrationApi(guest.integration);
    if (api?.apiOrigin) result.apiOrigin = api.apiOrigin;
    if (guest.integration.oauth) result.oauth = oauth(guest.integration.oauth);
  }
  if (guest.service) result.service = serviceScope(guest, guest.service);
  if (guest.links) {
    const { action, identifier, urls } = guest.links;
    result.links = { action, keys: unique(identifier?.keys), ...linkScope(urls) };
  }
  if (Array.isArray(guest.inlineWidgets) && guest.inlineWidgets.length) {
    result.inlineWidgets = guest.inlineWidgets.map(({ name, args, triggers, content }) =>
      ({ name, args: [...args], ...linkScope(triggers?.urls), content: content !== undefined }))
      .sort((a, b) => a.name < b.name ? -1 : 1);
  }
  if (Array.isArray(guest.waits) && guest.waits.length) result.wake = unique(guest.waits.map(wait => wait.id));
  return result;
}
export const effectiveGrants = binding<typeof API.effectiveGrants>('spaces.guestGrants');
export const sameCredentialTarget = binding<typeof API.sameCredentialTarget>('spaces.guestTarget');

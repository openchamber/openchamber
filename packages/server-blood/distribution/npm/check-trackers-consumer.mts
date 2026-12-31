import { createOutboundHandles } from '@openchamber/web/server/lib/source-control/outbound-handles.js';
import { TRACKER_ACCOUNTS_MAX, createTrackerAccounts, trackerAccountsPersistPath, type StoredTracker, type TrackerCredential } from '@openchamber/web/server/lib/trackers/extension-accounts.js';
import { createTrackerOAuth, oauthTargetOf, type TrackerOAuthTarget } from '@openchamber/web/server/lib/trackers/extension-oauth.js';
import { createTrackerSites, currentTrackerAccount, normalizeTrackerInstance } from '@openchamber/web/server/lib/trackers/extension-sites.js';
import { createExtensionTracker, isTrackerGuest, type ExtensionTrackerOptions } from '@openchamber/web/server/lib/trackers/extension-tracker.js';
import { createExtensionTrackers, type ExtensionTrackersOptions } from '@openchamber/web/server/lib/trackers/extension-trackers.js';
import { BUILT_IN_TRACKERS, createTrackerRegistry, type ExtensionTrackerEntry } from '@openchamber/web/server/lib/trackers/registry.js';
import { TrackerRouteError, routeError } from '@openchamber/web/server/lib/trackers/route-error.js';
import { registerTrackerRoutes } from '@openchamber/web/server/lib/trackers/routes.js';
import { createTrackerSessionStatus } from '@openchamber/web/server/lib/trackers/session-status.js';
import { createSessionStatusRuntime } from '@openchamber/web/server/lib/trackers/session-status-runtime.js';
import type { TrackerAuthStatus, TrackerRegistry } from '@openchamber/web/server/lib/trackers/tracker-contract.js';

type Rest = Pick<ExtensionTrackersOptions, 'listGuests' | 'currentGuest' | 'emitChanged'>;

export async function serve(app: Parameters<typeof registerTrackerRoutes>[0], dataDir: string, rest: Rest) {
  const accounts = createTrackerAccounts({ persistPath: trackerAccountsPersistPath(dataDir) });
  const registry = createTrackerRegistry(BUILT_IN_TRACKERS, { foreignIds: ['github'] });
  const sessionStatus = createTrackerSessionStatus({ registry, maxPending: 10 });
  const hosts = createExtensionTrackers({ ...rest, accounts, registry, sessionStatus, handles: createOutboundHandles(),
    oauth: createTrackerOAuth({ now: () => 1 }), persistPath: dataDir });
  const routes: TrackerRegistry = registry;
  registerTrackerRoutes(app, { registry: routes });
  await hosts.reconcile();
  const credential: TrackerCredential = { kind: 'token', token: 'token', login: null };
  const view = await accounts.connect('ext-a', { instance: 'https://a.example', account: { providerId: '1', login: null }, credential });
  const instance: string | null | undefined = view?.instance;
  const stored: StoredTracker | null = await accounts.read('ext-a');
  const current: string | undefined = currentTrackerAccount(stored)?.key;
  return { instance, current, full: view?.accounts.length === TRACKER_ACCOUNTS_MAX, origin: normalizeTrackerInstance('https://a.example') };
}
export async function open(options: ExtensionTrackerOptions, entry: ExtensionTrackerEntry) {
  const guest = await options.currentGuest('a');
  if (!isTrackerGuest(guest)) throw routeError(404, 'NO_GUEST', undefined);
  const wire: 1 = guest.tracker.wire;
  const tracker = createExtensionTracker(options);
  const status: TrackerAuthStatus = await tracker.auth.status({ origin: null });
  const link: { identifier: string; instance: string } | null = createTrackerSites({ ...options, label: 'A' }).matchUrl('https://a.example/issue/1');
  const target: TrackerOAuthTarget = oauthTargetOf({ authorizeUrl: '/a', tokenUrl: '/t' }, 'https://a.example');
  const runtime = createSessionStatusRuntime({ label: 'a', post: input => tracker.sessionStatus.post(input) });
  runtime.stop();
  const code: string = new TrackerRouteError(409, 'CODE', 'message').code;
  return { wire, status, link, target, code, uncached: entry.uncached };
}

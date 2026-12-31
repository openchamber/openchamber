import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { BrowserControlError, createBrowserControlBroker, type BrowserControlRequest } from '@openchamber/web/server/lib/browser-control/broker.js';
import { createBrowserClientEvents, type BrowserClientEvent } from '@openchamber/web/server/lib/browser-control/client-events.js';
import { createPreferredBrowserClient, type BrowserEventClient, type PreferredBrowserClient } from '@openchamber/web/server/lib/browser-control/preferred-client.js';
import { createBrowserControlRouter, isBrowserProviderGuest, type BrowserControlRouterOptions, type BrowserProviderGuest } from '@openchamber/web/server/lib/browser-control/provider.js';
import { registerBrowserControlRoutes } from '@openchamber/web/server/lib/browser-control/routes.js';
import { createUploadStore, registerUploadRoute, resolveUploadFiles, UploadRefusedError, type UploadFile } from '@openchamber/web/server/lib/browser-control/uploads.js';
import type { BrowserControlApp } from '@openchamber/web/server/lib/browser-control/http-contracts.js';
import { createDevServerPageProber, extractIconHref, extractPageTitle, probeDevServerPage, type DevServerPageProbe } from '@openchamber/web/server/lib/dev-servers/page-probe.js';
import { isLocallyReachableHost, parseLsofCwds, parseLsofListeners, parseNetstatListeners, parseProcNetTcpListeners, selectDevServerCandidates, type DevServerListener } from '@openchamber/web/server/lib/dev-servers/parse.js';
import { createDevServerScanner, registerDevServerRoutes, type DevServerDiscoveryResult, type DevServerRouteApp } from '@openchamber/web/server/lib/dev-servers/routes.js';
import { createDevTunnelRuntime, isDevTunnelPath } from '@openchamber/web/server/lib/dev-tunnel/runtime.js';
import type { DevTunnelRuntimeOptions } from '@openchamber/web/server/lib/dev-tunnel/contracts.js';

declare const app: BrowserControlApp & DevServerRouteApp;
declare const express: Parameters<typeof registerBrowserControlRoutes>[1]['express'];
declare const guest: BrowserProviderGuest | null;
declare const routing: Omit<BrowserControlRouterOptions, 'broker'>;
declare const tunnel: Omit<DevTunnelRuntimeOptions, 'server' | 'discoverDevServers'>;

const clients = new Set<BrowserEventClient>();
const events = createBrowserClientEvents({ clients, writeEvent(client, event: BrowserClientEvent) {
  const id: string | undefined = client.openchamberConnectionId;
  if (event.type === 'openchamber:browser-control-request') event.properties.preferredConnectionId satisfies string | null;
  else event.properties.connectionId satisfies string;
  void id;
} });
const preferred: PreferredBrowserClient = createPreferredBrowserClient({ getClients: () => clients, broadcast: (id: string) => { void id; } });
const broker = createBrowserControlBroker({ emitRequest: (request: BrowserControlRequest) => events.emitRequest(request) });
const count: number = broker.pendingCount;
// @ts-expect-error pendingCount is read-only.
broker.pendingCount = 1;
// @ts-expect-error viewport is a closed set.
void broker.request('browser.open', { viewport: 'watch' });
const router = createBrowserControlRouter({ broker, ...routing });
const status: number = new BrowserControlError('failed').status;
if (isBrowserProviderGuest(guest)) guest.service.provides satisfies unknown;
const store = createUploadStore();
registerBrowserControlRoutes(app, { express, broker, preferredClient: preferred });
registerUploadRoute(app, { store });
const files: UploadFile[] = await resolveUploadFiles({ paths: ['a'], directory: null }).catch(error => {
  if (error instanceof UploadRefusedError) return [];
  throw error;
});
const scanner = createDevServerScanner({ spawn, platform: process.platform });
const prober = createDevServerPageProber({ fetch, concurrency: 1 });
registerDevServerRoutes(app, { scanner, getOwnPorts: () => [1], pageProber: prober });
const found: DevServerDiscoveryResult = await scanner.discover({ ownPorts: [1] });
if (found.ok) found.servers[0]?.url satisfies string | undefined;
else found.reason satisfies 'netstat-unavailable' | 'no-listener-source';
const rows: DevServerListener[] = [parseLsofListeners, parseNetstatListeners, parseProcNetTcpListeners].flatMap(parse => parse(null));
const folders: Map<number, string> = parseLsofCwds(null);
const page: DevServerPageProbe = await probeDevServerPage(fetch, 1, 1);
const runtime = createDevTunnelRuntime({ ...tunnel, server: createServer(), discoverDevServers: () => scanner.discover() });
runtime.dispose();
export { count, router, status, files, folders, page, runtime };
export const text: (string | null)[] = [extractPageTitle(''), extractIconHref('')];
export const flags: boolean[] = [isLocallyReachableHost('::1'), isDevTunnelPath(undefined)];
export const selected = selectDevServerCandidates(rows, { ownPids: [1] });

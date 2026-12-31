import http from 'node:http';
import { Readable, type Duplex } from 'node:stream';
import { createApiAuthGate, isInboundWebhookRequest, isRouteGatedApiRequest } from '@openchamber/web/server/lib/server-frame/api-auth-gate.js';
import { configureHttpServer, createBootstrapRuntime } from '@openchamber/web/server/lib/server-frame/bootstrap-runtime.js';
import { registerCommonRequestMiddleware, type CommonRequestDependencies } from '@openchamber/web/server/lib/server-frame/common-request-middleware.js';
import { registerAuthAndAccessRoutes, registerServerStatusRoutes, type AuthAndAccessDependencies, type DirectPairingCandidate } from '@openchamber/web/server/lib/server-frame/core-routes.js';
import { createFeatureRoutesRuntime } from '@openchamber/web/server/lib/server-frame/feature-routes-runtime.js';
import { createServerStartupRuntime, type ListenOptions, type ServerReadyMessage } from '@openchamber/web/server/lib/server-frame/server-startup-runtime.js';
import { createServerUtilsRuntime } from '@openchamber/web/server/lib/server-frame/server-utils-runtime.js';
import { createGracefulShutdownRuntime, type ShutdownOptions } from '@openchamber/web/server/lib/server-frame/shutdown-runtime.js';
import { createStartupPipelineRuntime } from '@openchamber/web/server/lib/server-frame/startup-pipeline-runtime.js';
import { createStaticRoutesRuntime, type StaticRoutesDependencies } from '@openchamber/web/server/lib/server-frame/static-routes-runtime.js';
import { attachRealtimeProxy, buildRealtimeProxyWsUrl, type RealtimeProxyOptions } from '@openchamber/web/server/lib/realtime-proxy.js';
import type { UpstreamAuth, UpstreamPolicy } from '@openchamber/web/server/lib/upstreams/contracts.js';
import { createUpstreamEventSources, readCappedText, type UpstreamEventSources, type UpstreamPending } from '@openchamber/web/server/lib/upstreams/event-sources.js';
import { createStreamAgents, createUpstreamForwarder, type ForwardOptions, type InsideResponse } from '@openchamber/web/server/lib/upstreams/forwarder.js';
import { createUpstreamSessionIndex } from '@openchamber/web/server/lib/upstreams/session-index.js';
import { createSocketTracker } from '@openchamber/web/server/lib/upstreams/sockets.js';

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const same = <A, B>(_matches: Same<A, B>) => {};
declare const auth: UpstreamAuth;
declare const policy: UpstreamPolicy;
declare const connect: (id: string) => Promise<Duplex>;

const connections = createStreamAgents({ connect, host: id => id });
const agent: http.Agent = connections.agentFor('a');
const forwarder = createUpstreamForwarder({ connections, auth, policy });
same<ReturnType<typeof forwarder.requestInside>, Promise<InsideResponse>>(true);
same<ForwardOptions['timeoutMs'], number | undefined>(true);
// @ts-expect-error The credential source is required.
createUpstreamForwarder({ policy });
same<ReturnType<typeof readCappedText>, Promise<string>>(true);
same<ReturnType<typeof createUpstreamEventSources>, UpstreamEventSources>(true);
declare const pending: UpstreamPending;
same<typeof pending[string]['forms'] extends object[] ? true : false, true>(true);
const sockets = createSocketTracker<Duplex>();
same<ReturnType<typeof sockets.all>, Duplex[]>(true);
same<Parameters<typeof createUpstreamSessionIndex>['length'], 1>(true);

const startup: Parameters<ReturnType<typeof createServerStartupRuntime>['startListeningAndMaybeTunnel']>[0] = {
  port: 0, bindHost: '127.0.0.1', unauthenticatedLan: false, startupTunnelRequest: null, onTunnelReady: null,
} satisfies ListenOptions;
same<ServerReadyMessage['type'], 'openchamber:ready'>(true);
same<ReturnType<ReturnType<typeof createGracefulShutdownRuntime>['gracefulShutdown']>, Promise<void>>(true);
const options: ShutdownOptions = { exitProcess: false };
// @ts-expect-error Exit is a boolean.
const wrong: ShutdownOptions = { exitProcess: 'no' };
same<ReturnType<ReturnType<typeof createServerUtilsRuntime>['waitForOpenCodePort']>, Promise<number | null>>(true);
same<DirectPairingCandidate['type'], 'lan' | 'tunnel'>(true);
same<ReturnType<typeof configureHttpServer>, string | undefined>(true);
const proxy = attachRealtimeProxy({ app: null, server: null, getDesktopRuntimeConfig: null } satisfies RealtimeProxyOptions);
proxy.stop();
const url: string = buildRealtimeProxyWsUrl('http://a', 'ws://b');
export type Dependencies = [AuthAndAccessDependencies, CommonRequestDependencies, StaticRoutesDependencies];
export { agent, options, startup, url, wrong, Readable, createApiAuthGate, isInboundWebhookRequest, isRouteGatedApiRequest, createBootstrapRuntime, registerCommonRequestMiddleware, registerAuthAndAccessRoutes, registerServerStatusRoutes, createFeatureRoutesRuntime, createStartupPipelineRuntime, createStaticRoutesRuntime };

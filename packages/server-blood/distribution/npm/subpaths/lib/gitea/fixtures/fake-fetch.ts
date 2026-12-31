import fixtures from './api.json' with { type: 'json' };
import { fixtureKey } from '../../../forge-fetch.js';
import type { FixtureCall, FixtureRequestInit, FixtureRoutes } from '../../../../contracts/lib/gitea/fixtures/fake-fetch.js';
export type * from '../../../../contracts/lib/gitea/fixtures/fake-fetch.js';
export { fixtures };
export const ORIGIN = 'https://gitea.example.com';
export const HEAD = fixtures.forkPull.head.sha;
export const MERGE_BASE = fixtures.forkPull.merge_base;
export const replay = ({ status, body }: { status: number; body: string }) =>
  new Response(body, { status, headers: { 'content-type': body.startsWith('{') ? 'application/json' : 'text/plain' } });

export function fakeGitea(routes: FixtureRoutes = {}) {
  const calls: FixtureCall[] = [];
  return { fetch: async (input: string | URL, init: FixtureRequestInit = {}) => {
    const url = new URL(String(input));
    const call: FixtureCall = {
      method: init.method ?? 'GET', url, headers: init.headers ?? {}, redirect: init.redirect,
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const key = fixtureKey(call.method, url.pathname, false);
    if (!Object.hasOwn(routes, key)) return new Response(JSON.stringify({ message: `no fixture for ${key}` }), { status: 404 });
    const value = routes[key] instanceof Function ? await routes[key](call) : routes[key];
    if (value instanceof Response) return value;
    return typeof value === 'string' ? new Response(value, { headers: { 'content-type': 'text/plain' } })
      : Response.json(JSON.parse(JSON.stringify(value)));
  }, calls };
}
export const resolveForkRemote = async () => ({ repos: [{
  owner: 'bob', name: 'app', repoPath: 'bob/app', url: `${ORIGIN}/bob/app`, remoteName: 'origin',
}] });
export function forkNetworkRoutes(extra: FixtureRoutes = {}): FixtureRoutes {
  return {
    'GET /user': fixtures.user,
    'GET /version': fixtures.version,
    'GET /repos/bob/app': fixtures.forkRepo,
    'GET /repositories/1': fixtures.upstreamRepo,
    'GET /repos/alice/app': fixtures.upstreamRepo,
    'GET /repos/alice/app/pulls/1': fixtures.forkPull,
    [`GET /repos/alice/app/commits/${HEAD}/status`]: fixtures.combinedStatus,
    ...extra,
  };
}

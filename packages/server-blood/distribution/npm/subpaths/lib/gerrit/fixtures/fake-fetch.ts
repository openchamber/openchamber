import fixtures from './api.json' with { type: 'json' };
import { fixtureKey } from '../../../forge-fetch.js';
import type { GerritFixtureCall, GerritFixtureRequestInit, GerritFixtureRoutes, GerritFixtureReplay } from '../../../../contracts/lib/gerrit/fixtures/fake-fetch.js';
export type * from '../../../../contracts/lib/gerrit/fixtures/fake-fetch.js';
export { fixtures };
export const ORIGIN = 'https://gerrit.example.com';
export const { ps3: PS3, ps2: PS2 } = fixtures.shas;
export const CHANGE = '/changes/platform%2Fapp~42';
export const replay = ({ status, body, contentType = 'text/plain;charset=utf-8' }: GerritFixtureReplay) =>
  new Response(body, { status, headers: { 'content-type': contentType } });
export const gerritBase64 = (value: string) => new Response(value, { headers: {
  'content-type': 'text/plain;charset=iso-8859-1', 'x-fyi-content-encoding': 'base64',
} });

export function fakeGerrit(routes: GerritFixtureRoutes = {}) {
  const calls: GerritFixtureCall[] = [];
  return { fetch: async (input: string | URL, init: GerritFixtureRequestInit = {}) => {
    const url = new URL(String(input));
    const call: GerritFixtureCall = {
      method: init.method ?? 'GET', url, headers: init.headers ?? {}, redirect: init.redirect,
      authenticated: url.pathname.startsWith('/a/'), body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const key = fixtureKey(call.method, url.pathname, true);
    if (!Object.hasOwn(routes, key)) return new Response(`Not found: ${key}`, { status: 404 });
    const route = routes[key];
    const value = route instanceof Function ? await route(call) : route;
    return value instanceof Response ? value : replay({
      status: 200, body: `)]}'\n${JSON.stringify(value)}`, contentType: 'application/json;charset=utf-8',
    });
  }, calls };
}
export const resolvePlatformApp = async () => ({ repos: [{
  owner: 'platform', name: 'app', project: 'platform/app', repoPath: 'platform/app',
  url: `${ORIGIN}/admin/repos/platform/app`, remoteName: 'origin',
}] });
export function changeRoutes(extra: GerritFixtureRoutes = {}) {
  return {
    'GET /accounts/self': fixtures.accountSelf,
    'GET /config/server/version': fixtures.version,
    'GET /projects/platform%2Fapp/HEAD': fixtures.projectHead,
    [`GET ${CHANGE}`]: fixtures.change,
    [`GET ${CHANGE}/comments`]: fixtures.comments,
    [`GET ${CHANGE}/revisions/current/related`]: fixtures.related,
    [`GET ${CHANGE}/revisions/${PS3}/files/`]: fixtures.files,
    [`GET ${CHANGE}/revisions/${PS3}/patch`]: () => gerritBase64(fixtures.patch),
    ...extra,
  };
}

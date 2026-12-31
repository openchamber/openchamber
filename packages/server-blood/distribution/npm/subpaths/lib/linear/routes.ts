import { isRecord, isBoolean, isNumber } from '../shared/object-guards.js';
import express from 'express';
import { readLinearAuthStatus, disconnectCurrentLinearWorkspace, storeLinearAuthorization } from './auth-status.js';
import { readTrimmedString as trim } from './parse.js';
import { resolveEffectiveSessionOrigin } from '../trackers/session-origin.js';
import { renderOauthCallbackPage } from '../shared/oauth-callback-page.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { registerLinearRoutes as Register } from '../../../contracts/lib/linear/routes.js';
import type { linearLibraries } from './index.js';

const body = express.json({ limit: '16kb' });
const libraries = async () => (await import('./index.js')).linearLibraries;
function query(req: Request, key: string) {
  const value = req.query?.[key];
  return trim(Array.isArray(value) ? value[0] : value);
}
function page(title: string, message: string, desktop: boolean) {
  return renderOauthCallbackPage({ title, message,
    trustedCss: `  a.return { display: inline-block; margin-top: 1.5rem; padding: 0.5rem 1.25rem; border-radius: 0.5rem;
             border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); color: inherit; text-decoration: none; }
`,
    trustedHtml: desktop ? `<a class="return" href="openchamber://focus/linear-auth">Return to OpenChamber</a>
<script>window.location.href = 'openchamber://focus/linear-auth';</script>
` : '',
  });
}
function reject(message: string, status = 400): never { throw Object.assign(new Error(message), { routeStatus: status }); }
type Body = { origin?: unknown; id?: unknown; stateId?: unknown; sessionId?: unknown; kind?: unknown; issueIdentifier?: unknown; sessionOrigin?: unknown; sessionComments?: unknown; organizationId?: unknown };
type Handler = (api: typeof linearLibraries, req: Request<Body>) => object;
function route(fallback: string, run: Handler, userErrors = false): RequestHandler<Body> {
  return async (req, res) => {
    try { return res.json(await run(await libraries(), req)); }
    catch (error) {
      const cause = isRecord(error) ? error : {};
      const invalid = userErrors && (cause.code === 'INVALID' || cause.userError === true);
      const status = isNumber(cause.routeStatus) ? cause.routeStatus : invalid ? 400 : 500;
      if (status === 500) console.error(`${fallback}:`, error);
      return res.status(status).json({ error: cause.message || fallback });
    }
  };
}
export const registerLinearRoutes: typeof Register = (app, { resolvePublicSessionOrigin, getActiveTunnel } = {}) => {
  app.get('/linear/oauth/callback', async (req, res) => {
    try {
      const api = await libraries();
      const result = await api.consumeAuthorizationCallback({ code: query(req, 'code'), state: query(req, 'state'),
        error: query(req, 'error'), errorDescription: query(req, 'error_description') });
      await storeLinearAuthorization(api, result);
      res.status(200).type('html').send(page('Authorization Complete', 'You can close this tab and return to OpenChamber.', result.origin === 'desktop'));
    } catch (error) {
      const info = isRecord(error) ? error : {};
      const bad = error instanceof Error && ['UNKNOWN_STATE', 'MISSING_CODE', 'ACCESS_DENIED'].includes(String(info.code));
      const message = error instanceof Error ? error.message : 'Linear authorization failed. Return to OpenChamber and click Connect again.';
      res.status(bad ? 400 : 502).type('html').send(page('Authorization Failed', message, info.origin === 'desktop'));
    }
  });
  app.get('/api/linear/auth/status', route('Failed to get Linear auth status', api => readLinearAuthStatus(api)));
  app.post('/api/linear/auth/start', body, route('Failed to start Linear authorization', async (api, req) => {
    try { return await api.startAuthorization({ origin: req.body?.origin === 'desktop' ? 'desktop' : 'web' }); }
    catch (error) {
      if (isRecord(error) && error.code === 'LINEAR_CLIENT_ID_MISSING') reject(String(error.message));
      throw error;
    }
  }));
  app.get('/api/linear/issues/list', route('Failed to list Linear issues', (api, req) => api.listLinearIssues({
    query: query(req, 'query'), cursor: query(req, 'cursor'), status: query(req, 'status'),
    assignee: query(req, 'assignee'), teamId: query(req, 'teamId'), priority: query(req, 'priority'),
  })));
  app.get('/api/linear/issues/get', route('Failed to load Linear issue', (api, req) => api.getLinearIssue(query(req, 'id') || reject('id is required'))));
  app.get('/api/linear/issues/states', route('Failed to load Linear workflow states', (api, req) => api.listLinearIssueStates(query(req, 'teamId') || reject('teamId is required')), true));
  app.post('/api/linear/issues/update', body, route('Failed to update Linear issue', (api, req) => api.updateLinearIssue({ id: req.body?.id, stateId: req.body?.stateId }), true));
  app.get('/api/linear/mapping', route('Failed to load Linear mapping', async api => {
    const result = await api.listLinearTeams();
    return result.connected === false ? { connected: false } : { connected: true, ...api.mergeLinearMappingView(api.readStoredLinearMapping(), result.teams) };
  }));
  app.put('/api/linear/mapping', body, route('Failed to save Linear mapping', async (api, req) => {
    if (!await api.getValidLinearAccessToken()) return { connected: false };
    const stored = api.setStoredLinearMapping(req.body);
    const result = await api.listLinearTeams();
    return { connected: true, ...api.mergeLinearMappingView(stored, result.connected === false ? [] : result.teams) };
  }, true));
  app.post('/api/linear/session-status', body, route('Failed to post Linear session status', async (api, req) => {
    const { kind, sessionId, issueIdentifier, sessionOrigin } = req.body ?? {};
    return api.postLinearSessionStatus({ kind, sessionId, issueIdentifier, sessionOrigin: trim(kind) === 'started'
      ? await resolveEffectiveSessionOrigin(trim(sessionOrigin), resolvePublicSessionOrigin, getActiveTunnel) : sessionOrigin });
  }, true));
  app.get('/api/linear/preferences', route('Failed to load Linear preferences', api => ({ sessionComments: api.getLinearSessionCommentsEnabled() })));
  app.put('/api/linear/preferences', body, route('Failed to save Linear preferences', async (api, req) => {
    const enabled = req.body?.sessionComments;
    if (!isBoolean(enabled)) reject('sessionComments must be a boolean');
    return { sessionComments: await api.setLinearSessionCommentsEnabled(enabled) };
  }));
  app.post('/api/linear/auth/activate', body, route('Failed to switch Linear workspace', apiActivate));
  app.delete('/api/linear/auth', route('Failed to disconnect Linear', async api => ({ success: true, removed: await disconnectCurrentLinearWorkspace(api) })));
};
const apiActivate: Handler = (api, req) => {
  const id = trim(req.body?.organizationId) || reject('organizationId is required');
  if (!api.activateLinearAuth(id)) reject('Linear workspace not found', 404);
  const auth = api.getLinearAuth();
  return auth ? api.toLinearPublicStatus(auth, api.getLinearAuthWorkspaces()) : { connected: false };
};

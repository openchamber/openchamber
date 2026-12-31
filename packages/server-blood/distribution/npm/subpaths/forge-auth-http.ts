import { binding } from './native.js';
import { failure, fields, forwarded, send, statusOf, text, unsupported, type Implementation, type Mount } from './forge-http.js';
import { isString } from './lib/shared/guards.js';
import { isProviderUsername } from './lib/source-control/provider-id.js';
import { insecureHttpGate } from './lib/source-control/request-instance.js';
import type { Request, Response, RequestHandler } from './lib/shared/http-contracts.js';
import type { ProviderDescriptor } from './lib/source-control/provider-contract.js';
import type { createOAuthFlowRegistry } from './lib/source-control/oauth-flow-registry.js';

type Flows = ReturnType<typeof createOAuthFlowRegistry>;
const publish = binding<(descriptor: ProviderDescriptor, instance: string, data: Awaited<ReturnType<Implementation['auth']['capabilities']>>) =>
  object>('forges.publishCapabilities');

async function complete(req: Request, res: Response, auth: Implementation['auth'], flows: Flows, provider: string, instance: string) {
  if (!auth.completeDeviceFlow) return unsupported(res);
  const flowId = text(fields(req.body).flowId);
  if (!flowId) return res.status(400).json({ error: 'flowId is required' });
  let flow;
  try { flow = flows.acquire({ flowId, provider, instance }); }
  catch (cause) {
    const { code } = fields(cause);
    if (code === 'SOURCE_CONTROL_OAUTH_FLOW_BUSY') return res.status(409).json({ error: 'OAuth flow is busy', code });
    if (code === 'SOURCE_CONTROL_OAUTH_FLOW_UNAVAILABLE') return res.status(410).json({ error: 'OAuth flow is unavailable', code });
    throw cause;
  }
  let acquired = true;
  try {
    const result = await auth.completeDeviceFlow({ instance, deviceCode: flow.deviceCode, clientId: flow.clientId }, {
      consume() { flows.consume(flowId); acquired = false; },
    });
    if (result.pending) { flows.release(flowId); acquired = false; }
    return res.json(result.body);
  } catch (error) {
    if (acquired) flows.release(flowId);
    throw error;
  }
}

export function mountAuth({ descriptor, target, base, load, instance: requestInstance }: Mount, flows: Flows) {
  const { id, label, routeAliases: aliases, authMethods, settings } = descriptor;
  const paths = (suffix: string) => {
    const extra = Object.entries(aliases?.extraAuthAliases ?? {}).filter(([, value]) => value === suffix).map(([name]) => name);
    const urls = [suffix, ...extra].flatMap(name => aliases?.authAliasPrefix
      ? [aliases.authAliasPrefix + name, base + name] : [base + name]);
    return urls.length === 1 ? urls[0] : urls;
  };
  if (aliases?.authAliasPrefix) {
    const retired: RequestHandler = (_, res) => res.status(410).json({
      error: `Legacy ${label} repository API is retired`, code: 'SOURCE_CONTROL_CONTEXT_REQUIRED',
    });
    for (const suffix of aliases.retiredGet) target.get(aliases.authAliasPrefix + suffix, retired);
    for (const suffix of aliases.retiredPost) target.post(aliases.authAliasPrefix + suffix, retired);
  }
  target.use([`${base}/capabilities`, `${base}/auth`], insecureHttpGate({ label, requestInstance, implementation: load }));
  const fallback = {
    capabilities: `probe ${label}`, status: `get ${label} auth status`, accounts: `list ${label} accounts`,
    start: `start ${label} device flow`, complete: `complete ${label} device flow`, token: `verify ${label} token`,
    'ssh-url': `save ${label} SSH URL`, activate: `activate ${label} account`, remove: `disconnect ${label}`,
    cli: `inspect ${authMethods.cli ? authMethods.cli.tool : label} authentication`,
  };
  type Action = keyof typeof fallback;
  const register = (action: Action, method: 'get' | 'post' | 'delete') => {
    const path = action === 'capabilities' ? `${base}/capabilities` : paths(action === 'remove' ? '/auth' : `/auth/${action}`);
    target[method](path, async (req, res) => {
      const device = action === 'start' || action === 'complete';
      if (device) res.set('Cache-Control', 'no-store');
      let impl;
      try {
        impl = await load();
        const { auth } = impl;
        if ((device && !authMethods.device) || (action === 'start' && !auth.startDeviceFlow) ||
          (action === 'complete' && !auth.completeDeviceFlow) || (action === 'token' && !authMethods.pat) ||
          (action === 'ssh-url' && (!settings.some(row => row.key === 'sshUrl') || !auth.setSshUrl)) ||
          (action === 'cli' && (!authMethods.cli || !auth.setCliDisabled))) return unsupported(res);
        let instance;
        try { instance = requestInstance(req); }
        catch (error) {
          if (action === 'token' || action === 'ssh-url') return res.status(400).json({ error: fields(error).message });
          throw error;
        }
        const body = fields(req.body);
        switch (action) {
          case 'capabilities': return res.json(publish(descriptor, instance,
            await auth.capabilities({ instance, noDeviceGrant: req.query?.noDeviceGrant === '1' })));
          case 'accounts': return res.json({ provider: id, instance, accounts: await auth.accounts({ instance }) });
          case 'status': return res.json(await auth.status({ instance }));
          case 'start': {
            if (!auth.startDeviceFlow) return unsupported(res);
            const { flow, result } = await auth.startDeviceFlow({ instance });
            const { deviceCode, clientId, expiresIn } = flow;
            const { flowId } = flows.register({ provider: id, instance, deviceCode, clientId, expiresIn });
            return res.json({ flowId, ...result });
          }
          case 'complete': return await complete(req, res, auth, flows, id, instance);
          case 'activate': return res.json(await auth.activate({ instance, accountId: isString(body.accountId) ? body.accountId : '' }));
          case 'cli': return res.json(await auth.setCliDisabled?.({ instance, disabled: Boolean(body.disabled) }));
          case 'ssh-url': {
            const sshUrl = body.sshUrl ?? null;
            if (sshUrl !== null && !isString(sshUrl)) return res.status(400).json({ error: 'sshUrl must be a string' });
            return res.json(await auth.setSshUrl?.({ instance, sshUrl }));
          }
          case 'remove': {
            const value = req.query?.accountId ?? body.accountId;
            const accountId = text(value);
            if (!accountId || accountId !== value) return res.status(400).json({ error: 'accountId is required' });
            return res.json(await auth.remove({ instance, accountId }));
          }
          case 'token': {
            const token = text(body.token);
            if (!token) return res.status(400).json({ error: 'token is required' });
            if (!settings.some(row => row.type === 'username')) return res.json(await auth.connectToken({ instance, token }));
            const username = text(body.username);
            if (!isProviderUsername(username)) return res.status(400).json({ error: 'username is required' });
            return res.json(await auth.connectToken({ instance, token, username }));
          }
        }
      } catch (cause) {
        if (action !== 'capabilities') {
          const answered = forwarded(res, cause) ?? (action === 'start' ? null : send(res, failure(cause, 'auth')));
          if (answered) return answered;
        }
        const { message, kind, sourceControlAuthUnknown } = fields(cause);
        if (action === 'status') {
          if (sourceControlAuthUnknown) return res.status(statusOf(kind)).json({ error: message });
          if (kind === 'unreachable' || kind === 'temporarily-unavailable') {
            try { return res.json({ provider: id, instance: requestInstance(req), status: kind, connected: false, message }); }
            catch { return res.status(400).json({ error: `Invalid ${label} instance URL` }); }
          }
        }
        const error = message || `Failed to ${fallback[action]}`;
        if (action === 'token' && kind === 'invalid-token') return res.status(401).json({ error: message || `${label} token is invalid`, code: 'INVALID_TOKEN' });
        if (!device && !['capabilities', 'token', 'ssh-url'].includes(action)) return res.status(400).json({ error });
        const status = impl ? impl.classifyFailure(cause) : 'provider-error';
        return res.status(statusOf(status)).json(device || action === 'capabilities' ? { error, status } : { error });
      }
    });
  };
  for (const name of ['capabilities', 'status', 'accounts'] as const) register(name, 'get');
  for (const name of ['start', 'complete', 'token', 'ssh-url', 'activate', 'cli'] as const) register(name, 'post');
  register('remove', 'delete');
  return () => target.get(paths('/me'), (_, res) => res.status(410).json({
    error: `${label} account user route is retired`, code: 'SOURCE_CONTROL_ACCOUNT_CONTEXT_REQUIRED',
  }));
}

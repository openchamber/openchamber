import { binding } from './native.js';
import { fields, send, failure } from './forge-http.js';
import { isPlainObject, isString } from './lib/shared/guards.js';
import { MAX_INSTANCE_ALIASES, instanceHostname, normalizeInstanceAlias, type InstanceAliasSnapshot } from './lib/source-control/instance-aliases.js';
import { publicProviderDescriptor } from './lib/source-control/provider-descriptors.js';
import { redactSensitiveText } from './lib/source-control/url-redaction.js';
import type { Response, Router } from './lib/shared/http-contracts.js';
import type { BindingIntentRequest } from './lib/source-control/binding-service-contracts.js';
import type { ProviderDescriptor } from './lib/source-control/provider-contract.js';
import type { SourceControlRouteOptions } from '../contracts/lib/source-control/routes.js';

type Providers = NonNullable<SourceControlRouteOptions['providers']>;
type Aliases = InstanceAliasSnapshot['providers'];
interface Entry { provider: string; instance: string; instanceSshUrl?: string; instanceAliases?: string[] }
const instances = binding<(descriptor: ProviderDescriptor, known: readonly string[], hosts: readonly { instance: string; sshUrl: string }[],
  aliases: Aliases) => Entry[]>('forges.listInstances');
const check = binding<(provider: string, instance: string, aliases: string[], listed: Entry[], stored: Aliases,
  host: typeof instanceHostname) => void>('forges.checkAliases');
export const missing = (res: Response) => res.status(404).json({
  error: 'Source control provider is unavailable', code: 'SOURCE_CONTROL_PROVIDER_UNAVAILABLE',
});
const base = '/api/source-control';
export function mountInstances(app: Router, providers: Providers, store: NonNullable<SourceControlRouteOptions['instanceAliasStore']>) {
  const list = async (includeAliases: boolean) => {
    let aliases: Aliases = {};
    if (includeAliases) {
      try { aliases = await store.list(); }
      catch (error) { console.warn('Failed to read source control instance aliases:', redactSensitiveText(fields(error).message)); }
    }
    const listed: Entry[] = [];
    const failed: string[] = [];
    for (const descriptor of providers.list()) {
      try {
        const impl = await providers.implementation(descriptor.id);
        const known = await impl?.auth.listInstances?.() ?? [];
        const hosts = await impl?.auth.listSshHosts?.() ?? [];
        listed.push(...instances(descriptor, known, hosts, aliases));
      } catch (error) {
        failed.push(descriptor.id);
        if (includeAliases) console.warn(`Failed to list ${descriptor.label} instances:`, redactSensitiveText(fields(error).message));
      }
    }
    return { listed, failed };
  };
  app.get(`${base}/providers`, (_, res) => res.json({
    providers: providers.list().map((entry, order) => publicProviderDescriptor(entry, order, entry.extension)),
  }));
  app.get(`${base}/instances`, async (_, res) => {
    const { listed: instances, failed: unavailableProviders } = await list(true);
    return res.json(unavailableProviders.length ? { instances, unavailableProviders } : { instances });
  });
  app.post(`${base}/instances/aliases`, async (req, res) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const descriptor = providers.list().find(row => row.id === body.provider);
    if (!descriptor) return missing(res);
    const { id, instance: rule } = descriptor;
    let instance;
    try { instance = rule.normalize(String(body.instance ?? '')); }
    catch { return res.status(400).json({ error: 'Source control instance is invalid', code: 'INVALID_SOURCE_CONTROL_INSTANCE' }); }
    if (!Array.isArray(body.aliases) || body.aliases.length > MAX_INSTANCE_ALIASES) {
      return res.status(400).json({ error: `At most ${MAX_INSTANCE_ALIASES} aliases`, code: 'INVALID_INSTANCE_ALIAS' });
    }
    let aliases;
    try { aliases = [...new Set(body.aliases.map(alias => normalizeInstanceAlias(rule.form, alias)))]; }
    catch (error) {
      const { message, alias } = fields(error);
      return res.status(400).json({ error: message, code: 'INVALID_INSTANCE_ALIAS', alias });
    }
    const { listed } = await list(false);
    if (rule.defaultInstances.includes(instance) || !listed.some(row => row.provider === id && row.instance === instance)) {
      return res.status(404).json({ error: 'Source control instance is unknown', code: 'SOURCE_CONTROL_INSTANCE_UNKNOWN' });
    }
    try {
      const saved = await store.set(id, instance, aliases, stored => check(id, instance, aliases, listed, stored, instanceHostname));
      return res.json({ aliases: saved });
    } catch (cause) {
      const { code, message, alias } = fields(cause);
      if (code === 'INSTANCE_ALIAS_TAKEN') return res.status(409).json({ error: message, code, alias });
      const lock = send(res, failure(cause, 'lock'));
      if (lock) return lock;
      console.warn('Failed to save source control instance aliases:', redactSensitiveText(message));
      return res.status(500).json({ error: 'Failed to save instance aliases', code: code ?? 'INSTANCE_ALIASES_FAILED' });
    }
  });
}
function bindingFailure<Cause>(res: Response, cause: Cause) {
  const reply = send(res, failure(cause, 'binding'));
  if (reply) return reply;
  console.error('Source control binding request failed:', redactSensitiveText(fields(cause).message));
  return res.status(500).json({ error: 'Source control binding request failed' });
}
export function mountBindings(app: Router, service: NonNullable<SourceControlRouteOptions['bindingService']>,
  changed: SourceControlRouteOptions['onRepositoryTransportChanged']) {
  for (const [path, action] of [['repository-context', 'resolveContext'], ['binding', 'get']] as const) {
    app.get(`${base}/${path}`, async (req, res) => {
      try {
        if (action === 'get') res.set('Cache-Control', 'no-store');
        const value = req.query?.directory;
        const directory = Array.isArray(value) ? value[0] : value;
        return res.json(await service[action](isString(directory) ? directory : ''));
      } catch (error) { return bindingFailure(res, error); }
    });
  }
  for (const [path, action, transport] of [
    ['provider', 'mutateProvider', false], ['transport', 'configureTransportBinding', true],
    ['transport/remove', 'removeTransportBinding', true], ['reset', 'resetRepositoryBinding', true], ['auxiliary', 'configureAuxiliaryBinding', false],
  ] as const) {
    app.post<BindingIntentRequest>(`${base}/binding/${path}`, async (req, res) => {
      try {
        const result = await service[action](req.body ?? {});
        if (transport && changed instanceof Function) {
          try { await changed(req.body?.directory, result); }
          catch (error) {
            console.warn('Repository transport configuration was not updated:', redactSensitiveText(fields(error).message));
            return res.status(500).json({
              error: 'The repository binding was saved, but its Git configuration could not be updated. Git in a terminal still uses the previous credentials; retry to apply it.',
              code: 'SOURCE_CONTROL_TRANSPORT_CONFIG_PARTIAL', committed: true,
            });
          }
        }
        return res.json(action === 'resetRepositoryBinding' || !service.present ? result : await service.present(result));
      } catch (error) { return bindingFailure(res, error); }
    });
  }
}

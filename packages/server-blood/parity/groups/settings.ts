import { createHash } from 'node:crypto';
import type { Group, Json } from '../model.ts';

const surface = { surface: ['web', 'desktop', 'vscode', 'mobile', 'Web', ' web ', '', 'toaster'] };
const provider = { provider: ['openai', 'stub', 'my-provider', 'a.b_c', 'UPPER', '%20', 'a%2Fb', '..%2Fx', '__proto__', 'constructor', 'ключ', 'x'.repeat(200)] };

const lib = 'packages/web/server/lib';
const routes = `${lib}/opencode/routes.ts@handler`;
const projections = `${lib}/opencode/settings-projections.ts`;
const catalog = `${lib}/opencode/machine-catalog-view.ts`;
const store = ['helpers', 'runtime', 'files', 'file-state', 'normalization-runtime', 'projects', 'session-limits', 'session-work', 'sidebar', 'typography', 'dictation', 'chat-enums', 'chat-activity', 'machines', 'outbound-proxy',
  'selection-quick-replies', 'changes-view', 'migrated-reader', 'exclusive-save', 'reconciliation'].map((name) => `${lib}/settings/settings-${name}.ts`);

export const settings: Group = {
  name: 'settings',
  // Old source that knows the keys and their values.
  sources: ['packages/web/server/lib/settings', 'packages/web/server/lib/opencode', 'packages/web/server/lib/quota', 'packages/web/server/lib/spaces',
    'packages/web/server/lib/appearance', 'packages/web/server/lib/account-sync', 'packages/web/server/lib/session-work', 'packages/web/server/lib/permission-auto-accept'],
  registry: 'packages/web/server/lib/settings/settings-registry.json',
  // Files that hold the state of the group. They are put back before every sequence.
  state: ['settings.json', 'preferences.json', 'cloudflare-managed-remote-tunnels.json'],
  view(file, content) {
    if (file === 'cloudflare-managed-remote-tunnels.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      const rows = (content as { tunnels?: unknown }).tunnels;
      if (Array.isArray(rows)) return { ...content, tunnels: rows.map((row) => row && typeof row === 'object' && !Array.isArray(row) && typeof row.token === 'string'
        ? { ...row, token: row.token ? `<sha:${createHash('sha256').update(row.token).digest('hex').slice(0, 16)}>` : '' } : row) };
      return content;
    }
    if (file !== 'preferences.json' || !content || typeof content !== 'object' || Array.isArray(content)) return content;
    const { fields, ...rest } = content;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return content;
    const out: Record<string, Json> = rest;
    for (const [key, entry] of Object.entries(fields)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { out[key] = entry; continue; }
      const { value, updatedAt, surfaces, ...more } = entry;
      if (value !== undefined) out[key] = value;
      out[`${key} saved at`] = updatedAt ?? null;
      if (surfaces !== undefined) out[`${key} per client`] = surfaces;
      if (Object.keys(more).length > 0) out[`${key} more`] = more;
    }
    return out;
  },
  routes: [
    { method: 'GET', path: '/api/config/settings', query: surface, code: [routes, `${lib}/settings/settings-helpers.ts`] },
    { method: 'PUT', path: '/api/config/settings', query: { ...surface, client: ['window-1', 'bad id', ''] }, body: 'fields', code: [routes, ...store] },
    { method: 'GET', path: '/api/behavior/settings', query: surface, code: [projections] },
    { method: 'PUT', path: '/api/behavior/settings', query: surface, body: 'schema', code: [projections] },
    { method: 'GET', path: '/api/config/skills-catalog-settings', query: surface, code: [projections] },
    { method: 'PUT', path: '/api/config/skills-catalog-settings', query: surface, body: 'schema', code: [projections] },
    { method: 'GET', path: '/api/config/model-visibility', code: [`${lib}/settings/model-visibility.ts@handler`] },
    { method: 'PUT', path: '/api/config/model-visibility', body: 'schema', code: [`${lib}/settings/model-visibility.ts@handler`] },
    { method: 'GET', path: '/api/config/provider-account-switch/{provider}', params: provider, code: [`${lib}/settings/provider-account-switch.ts@handler`] },
    { method: 'PUT', path: '/api/config/provider-account-switch/{provider}', params: provider, body: 'schema', code: [`${lib}/settings/provider-account-switch.ts@handler`] },
    { method: 'GET', path: '/api/config/provider-icon/{provider}', params: provider, code: [`${lib}/appearance/provider-icon-routes.ts@handler`] },
    { method: 'PUT', path: '/api/config/provider-icon/{provider}', params: provider, body: 'schema', code: [`${lib}/appearance/provider-icon-routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/settings/capability', code: [`${lib}/opencode/machine-config-view.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/settings/config-view', upstream: ['/api/config'], code: [`${lib}/opencode/machine-config-view.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/settings/catalog/model', upstream: ['/api/model'], code: [catalog] },
    { method: 'GET', path: '/api/openchamber/settings/catalog/model/default', upstream: ['/api/model'], code: [catalog] },
    { method: 'GET', path: '/api/openchamber/settings/catalog/provider', upstream: ['/api/provider'], code: [catalog] },
    { method: 'GET', path: '/api/openchamber/settings/catalog/provider/{provider}', params: provider, upstream: ['/api/provider'], code: [catalog] },
  ],
};

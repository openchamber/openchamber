import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/appearance/pwa-manifest-routes.js';
import type { JsonValue } from '../shared/json-values.js';
import type { Query } from '../shared/http-contracts.js';
export type { PwaManifestDependencies, PwaSettings } from '../../../contracts/lib/appearance/pwa-manifest-routes.js';

type Normalize = API.PwaManifestDependencies['normalizePwaAppName'];
type Shortcut = { name: string; url: string };
const within = binding<(sessions: JsonValue[], directory: string) => JsonValue[]>('appearance.pwaSessions');
const recent = binding<(sessions: JsonValue[], name: Normalize) => Shortcut[]>('appearance.pwaShortcuts');
const describe = binding<(query: Query, stored: { name: string; orientation: string }, name: Normalize, orientation: Normalize,
  shortcuts: Shortcut[]) => object>('appearance.pwaManifest');

export const registerPwaManifestRoute: typeof API.registerPwaManifestRoute = (app, dependencies) => {
  const { normalizePwaAppName, normalizePwaOrientation } = dependencies;
  const cache = new Map<string | null, { at: number; shortcuts: Shortcut[] }>();

  async function listSessions(directory: string | null): Promise<JsonValue[]> {
    const query = directory ? `?directory=${encodeURIComponent(directory)}` : '';
    const response = await fetch(dependencies.buildOpenCodeUrl(`/api/session${query}`, ''), {
      headers: { Accept: 'application/json', ...dependencies.getOpenCodeAuthHeaders() }, signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return [];
    const body: JsonValue = await response.json().catch(() => null);
    const sessions = !Array.isArray(body) && hasProperties(body) ? body.data : body;
    return Array.isArray(sessions) ? sessions : [];
  }
  async function listRecent(directory: string | null) {
    const scoped = await listSessions(directory);
    if (!directory) return scoped;
    const sessions = within(scoped, directory);
    return sessions.length ? sessions : within(await listSessions(null), directory);
  }
  async function readShortcuts() {
    const at = Date.now();
    const resolved = await dependencies.resolveProjectDirectory({}).catch(() => null);
    const directory = resolved?.directory || null;
    const known = cache.get(directory);
    if (known && at - known.at < 5000) return known.shortcuts;
    const shortcuts = await listRecent(directory).then(sessions => recent(sessions, normalizePwaAppName)).catch(() => []);
    cache.set(directory, { at, shortcuts });
    return shortcuts;
  }

  async function readStored() {
    const settings = await dependencies.readSettingsFromDiskMigrated();
    return { name: normalizePwaAppName(settings?.pwaAppName, ''), orientation: normalizePwaOrientation(settings?.pwaOrientation, 'system') };
  }

  app.get('/manifest.webmanifest', async (req, res) => {
    const stored = await readStored().catch(() => ({ name: '', orientation: 'system' }));
    const allowed = await dependencies.isRequestAuthorized(req, res).catch(() => false);
    const manifest = describe(req.query, stored, normalizePwaAppName, normalizePwaOrientation, allowed ? await readShortcuts() : []);
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.type('application/manifest+json');
    res.send(JSON.stringify(manifest));
  });
};

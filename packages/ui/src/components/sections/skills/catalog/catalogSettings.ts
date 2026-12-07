import { z } from 'zod';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { remoteDirectoryHeaders } from '@/lib/locations/location';
import { runtimeFetch } from '@/lib/runtime-fetch';
import type { SkillCatalogConfig } from '@/lib/settings/parsers';

const schema = z.object({ skillCatalogs: z.array(z.object({
  id: z.string(), label: z.string(), source: z.string(), gitIdentityId: z.string().optional(), subpath: z.string().optional(),
})) });
const path = '/api/config/skills-catalog-settings';
const catalogIdentities = z.array(z.object({ id: z.string(), name: z.string(), transport: z.enum(['ssh', 'account']) }));

export async function readRemoteCatalogIdentities(directory: string) {
  const response = await runtimeFetch('/api/config/skills/catalog/identities', { directory });
  if (!response.ok) throw new Error(`Catalog identities: HTTP ${response.status}`);
  return catalogIdentities.parse(await response.json());
}

export async function readCatalogSettings(directory?: string | null) {
  const headers = remoteDirectoryHeaders(directory);
  if (!headers) return loadDesktopSettings();
  const response = await runtimeFetch(path, { headers });
  return response.ok ? schema.parse(await response.json()) : null;
}
export async function writeCatalogSettings(skillCatalogs: SkillCatalogConfig[], directory?: string | null) {
  const headers = remoteDirectoryHeaders(directory);
  if (!headers) return updateDesktopSettings({ skillCatalogs });
  return runtimeFetch(path, {
    method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ skillCatalogs }),
  });
}

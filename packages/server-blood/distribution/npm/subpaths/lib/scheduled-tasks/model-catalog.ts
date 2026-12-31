import { OpenCode } from '@opencode/client';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
import type { createModelCatalogReader as Create } from '../../../contracts/lib/scheduled-tasks/model-catalog.js';
export type { ModelCatalogDependencies } from '../../../contracts/lib/scheduled-tasks/model-catalog.js';

export const createModelCatalogReader: typeof Create = deps => {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders, createClient = OpenCode.make, isOpenCodeDirectoryTrusted: trusted } = deps;
  return async (directory = '') => {
    if (directory && trusted && !await trusted(directory)) {
      throw new OpenChamberControlError(`OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`, 403);
    }
    try {
      const baseUrl = new URL(buildOpenCodeUrl('/api/info', '')).origin;
      const headers = { ...getOpenCodeAuthHeaders() };
      if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
      const client = createClient({ baseUrl, headers, fetch });
      await waitForLocationPlugins(client);
      const result = await client.model.list();
      return Array.isArray(result?.data) ? result.data : [];
    } catch { return []; }
  };
};

import { setTimeout as wait } from 'node:timers/promises';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/catalog-reload.js';

export const mayBeReloading = binding<typeof API.mayBeReloading>('core.catalogReload');
export const readCatalogListing: typeof API.readCatalogListing = async (client, models, lists, retryEmpty = false) => {
  const signal = AbortSignal.timeout(3000);
  let latest = models;
  while ((retryEmpty || latest.length) && !signal.aborted && !lists(latest)) {
    await wait(250);
    const rows = await client.model.list(undefined, { signal }).then(page => page?.data, () => null);
    if (Array.isArray(rows) && rows.length) latest = rows;
  }
  return latest;
};

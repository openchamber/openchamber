import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { readConfigLayers } from './config-files.js';
import { readSectionEntry, toProviderEntity } from './config-v2.js';
import type * as API from '../../../contracts/lib/opencode/provider-discovery-owner.js';

const owner = binding<(id: string, checkout: string | null, layers: typeof readConfigLayers, read: typeof readSectionEntry, provider: typeof toProviderEntity, equal: typeof isDeepStrictEqual) => ReturnType<typeof API.providerDiscoveryOwner>>('models.owner');
export const providerDiscoveryOwner: typeof API.providerDiscoveryOwner = (id, checkout) => owner(id, checkout, readConfigLayers, readSectionEntry, toProviderEntity, isDeepStrictEqual);

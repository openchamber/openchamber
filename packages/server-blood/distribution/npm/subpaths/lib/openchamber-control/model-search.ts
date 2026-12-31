import { z } from 'zod';
import { binding } from '../../native.js';
import { readLocationCatalog } from '../opencode/location-plugins.js';
import { asNonEmptyString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/openchamber-control/model-search.js';

const refs = z.array(z.object({ providerID: z.string().min(1), modelID: z.string().min(1) }).nullable().catch(null)).catch([]).transform(items => items.filter(item => item !== null));
const preferences = binding<(settings: Parameters<typeof API.modelPreferences>[0], trim: typeof asNonEmptyString, schema: typeof refs) => ReturnType<typeof API.modelPreferences>>('models.preferences');
export const modelPreferences: typeof API.modelPreferences = settings => preferences(settings, asNonEmptyString, refs);

type Search = ReturnType<typeof API.createModelSearch>;
const search = binding<(input: Parameters<Search>[0], settings: unknown, models: unknown, providers: unknown, trim: typeof asNonEmptyString, compare: Intl.Collator['compare'], whitespace: RegExp) => Awaited<ReturnType<Search>>>('models.search');
const read = binding<(client: Awaited<ReturnType<Parameters<typeof API.createModelSearch>[0]["getClient"]>>, catalog: typeof readLocationCatalog) => ReturnType<typeof readLocationCatalog>>("models.readCatalog");
const { compare } = new Intl.Collator();
export const createModelSearch: typeof API.createModelSearch = ({ getClient, readSettings }) => async (input, directory) => {
  const client = await getClient(asNonEmptyString(input.directory) || asNonEmptyString(directory) || '');
  const [settings, [catalog, providers]] = await Promise.all([readSettings(), read(client, readLocationCatalog)]);
  return search(input, settings, catalog.data, providers.data, asNonEmptyString, compare, /\s+/);
};

import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createEmptyCustomProviderForm, validateCustomProvider } from './custom-provider-form';
import { persistCustomProvider } from './custom-provider-persistence';

const originalFetch = globalThis.fetch;
let respond: (url: string) => Promise<Response>;

beforeEach(() => {
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    return respond(url);
  }, { preconnect: () => {} });
});
afterEach(() => { globalThis.fetch = originalFetch; });

const save = async () => {
  const plan = validateCustomProvider({
    form: {
      ...createEmptyCustomProviderForm(), providerID: 'company', name: 'Company', baseURL: 'https://llm.example.com/v1', apiKey: 'sk-test',
      discovery: { format: 'openai' }, models: [],
    },
    t: (key) => key, existingProviderIDs: new Set(),
  }).result;
  if (!plan) throw new Error('The fixture form is not valid');
  const written: boolean[] = [];
  let keyFailed: false | 'new' | 'existing' = false;
  let failure = '';
  await persistCustomProvider(plan, { directory: '/work/app', remote: false, current: () => true, resolveScope: () => 'project' }, {
    t: (key) => key, onConfigWritten: (confirmed) => { written.push(confirmed); }, onKeyFailure: (created) => { keyFailed = created ? 'new' : 'existing'; }, onSaved: () => {},
    setCustomProviderIcon: () => {}, applyLogoPlan: async () => {},
  }).catch((error: Error) => { failure = error.message; });
  return { written, keyFailed, failure };
};

test('a confirmed write is reported before the key is tried, with whether the provider is new', async () => {
  for (const [created, keyFailed] of [[true, 'new'], [false, 'existing']]) {
    respond = async (url) => url.includes('/api/provider') ? Response.json({ created }) : new Response('', { status: 503 });
    expect(await save()).toMatchObject({ written: [true], keyFailed });
  }
});

test('reports an unknown outcome when the response is lost or the server fails', async () => {
  respond = async () => { throw new Error('connection lost'); };
  expect(await save()).toMatchObject({ written: [false], keyFailed: false });
  respond = async () => Response.json({ error: 'restart timed out' }, { status: 500 });
  expect(await save()).toEqual({ written: [false], keyFailed: false, failure: 'restart timed out' });
});

test('a refusal wrote nothing and is explained in the chosen language', async () => {
  respond = async () => Response.json({ error: 'English', code: 'provider_key_shared' }, { status: 409 });
  expect(await save()).toEqual({ written: [], keyFailed: false, failure: 'settings.providers.page.custom.error.providerID.keyShared' });
  respond = async () => Response.json({ error: 'English', code: 'provider_disabled' }, { status: 409 });
  expect((await save()).failure).toBe('settings.providers.page.custom.error.providerID.disabled');
});

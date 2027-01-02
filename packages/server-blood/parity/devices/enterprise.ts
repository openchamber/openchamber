// What an administrator may forbid. Every address that asks for the policy is tried under every policy, by the
// callers it knows. The policy is read at each request, so one server lives through all of them.
import { PAIRING } from '../fixtures.ts';
import { LAN, PORT, scene, type Ask, type Run } from './scene.ts';

const ON = { enterpriseMode: true };
const RELAY = 'wss://relay.example.com/ws';
export const policies: Record<string, string | Record<string, unknown> | null> = {
  'no file': null,
  'file without the mode': { organization: 'Lab' },
  'the mode is off': { enterpriseMode: false },
  'mode off, machines off': { remoteMachines: false },
  'mode off, machine files off': { remoteMachineFiles: false },
  on: ON,
  'on, network': { ...ON, allowNetworkAccess: true },
  'on, machines': { ...ON, remoteMachines: true },
  'on, machines and files': { ...ON, remoteMachines: true, remoteMachineFiles: true },
  'on, files without machines': { ...ON, remoteMachineFiles: true },
  'on, network and machines': { ...ON, allowNetworkAccess: true, remoteMachines: true },
  'on, own relay': { ...ON, relayUrl: RELAY },
  'on, own relay and machines': { ...ON, relayUrl: RELAY, remoteMachines: true },
  'on, relay that is no relay': { ...ON, relayUrl: 'https://relay.example.com' },
  'mode off, own relay': { relayUrl: RELAY },
  'on, webhooks': { ...ON, allowWebhooks: true },
  'on, everything else': { ...ON, organization: ' Lab ', jev: { url: 'http://127.0.0.1:45999/v1', model: 'jev', apiKey: 'invented' }, opencodeBinary: '/p/tools/opencode', hideBuiltinSkillCatalogs: true, desktopBackgroundServer: false,
    accountSync: true, accountSyncSecrets: true, permissionModes: ['safety'], permissionDefaultMode: 'safety', workflows: { enabled: true, autoApprove: 'leads', webhooksReadOnly: true }, allowedExtensions: ['lab'], allowLocalExtensions: true },
  'mode off, limits of agents': { permissionModes: ['auto'], permissionDefaultMode: 'ask', workflows: { enabled: false } },
  'unknown fields': { ...ON, somethingNew: 1 },
  'with a mark of byte order': `\ufeff${JSON.stringify(ON)}`,
  'broken JSON': '{ "enterpriseMode": false',
  'empty file': '',
  'a list': '[]',
  'null inside': 'null',
  'mode is text': { enterpriseMode: 'false' },
  'null for a switch': { enterpriseMode: true, allowNetworkAccess: null },
  'jev without an address': { jev: { model: 'x' } },
  'a mode that does not exist': { permissionModes: ['yolo'] },
  'default outside the modes': { permissionModes: ['ask'], permissionDefaultMode: 'auto' },
  'empty list of modes': { permissionModes: [] },
  'limit of workflows misspelled': { workflows: { autoApprove: 'sometimes' } },
  'empty name of an extension': { allowedExtensions: [' '] },
  'two faults': { enterpriseMode: 1, relayUrl: 5 },
  'empty relay': { ...ON, relayUrl: '  ' },
};
const env = { OPENCHAMBER_ENTERPRISE_MODE: '1' };
export const launches: Record<string, [Record<string, string>, (string | Record<string, unknown>)?]> = {
  'variable 1': [env], 'variable TRUE with spaces': [{ OPENCHAMBER_ENTERPRISE_MODE: ' TRUE ' }], 'variable yes': [{ OPENCHAMBER_ENTERPRISE_MODE: 'yes' }], 'variable 0': [{ OPENCHAMBER_ENTERPRISE_MODE: '0' }],
  'variable with network': [{ ...env, OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1' }], 'variable with machines': [{ ...env, OPENCHAMBER_ALLOW_REMOTE_MACHINES: 'true' }],
  'variable with machines and files': [{ ...env, OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1', OPENCHAMBER_ALLOW_REMOTE_MACHINE_FILES: '1' }], 'variable with relay': [{ ...env, OPENCHAMBER_RELAY_URL: RELAY }],
  'variable with webhooks': [{ ...env, OPENCHAMBER_ALLOW_WEBHOOKS: '1' }], 'variable with Jev': [{ ...env, OPENCHAMBER_JEV_URL: 'http://127.0.0.1:45999/v1', OPENCHAMBER_JEV_MODEL: 'jev' }],
  'permissions without the mode': [{ OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1', OPENCHAMBER_RELAY_URL: RELAY }],
  'file over variables': [{ OPENCHAMBER_ENTERPRISE_MODE: '0', OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1', OPENCHAMBER_RELAY_URL: RELAY, OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1', OPENCHAMBER_ALLOW_WEBHOOKS: '1' }, ON],
  'variable over a file without the mode': [{ ...env, OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1' }, { enterpriseMode: false, allowNetworkAccess: false, relayUrl: RELAY }],
  'broken file over variables': [{ OPENCHAMBER_ENTERPRISE_MODE: '0', OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1' }, '{'],
};

const post = (path: string, body: unknown = {}, as?: string): Ask => ({ method: 'POST', path, body, ...(as ? { as } : {}) });
const get = (path: string, as?: string): Ask => ({ path, ...(as ? { as } : {}) });
const put = (path: string, body: unknown, as?: string): Ask => ({ method: 'PUT', path, body, ...(as ? { as } : {}) });
const drop = (path: string, as?: string): Ask => ({ method: 'DELETE', path, ...(as ? { as } : {}) });
const SHARE = 'https://share.example.com/p/abcdefghijklmnop#k=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
// By what they let in or out. `who` are the keys a real caller of this kind would bring.
export const areas: Record<string, Ask[]> = {
  policy: [get('/api/openchamber/enterprise-policy'), get('/api/openchamber/enterprise-policy', 'phone'), get('/api/openchamber/enterprise-policy', 'hub'), get('/api/openchamber/enterprise-policy', 'none'),
    get('/api/openchamber/settings/capability'), get('/api/openchamber/settings/capability', 'hub')],
  // Keys given out earlier: does the policy still let them in?
  devices: [...['phone', 'browser', 'desktop', 'hub', 'quiet', 'plain', 'revoked'].flatMap((as) => [get('/auth/session', as), get('/api/version', as), get('/api/session', as)]), get('/api/client-auth/clients')],
  pairing: [get('/api/client-auth/pairing/transports'), get('/api/client-auth/connection/candidates'), get('/api/client-auth/connection/candidates', 'phone'), get('/api/client-auth/pairing/sessions'),
    ...[undefined, ['mobile'], ['desktop'], ['browser'], ['hub'], ['mobile', 'hub']].map((kinds) => post('/api/client-auth/pairing/sessions', { label: 'Invented', serverUrl: 'http://127.0.0.1:4500', ...(kinds ? { allowedClientKinds: kinds } : {}) })),
    post('/api/client-auth/pairing/sessions', { label: 'Invented', serverUrl: 'http://127.0.0.1:4500' }, 'phone'), post('/api/client-auth/pairing/sessions', { label: 'Invented' }, 'hub'),
    post('/api/client-auth/pairing/redeem', { pairingId: 'pair_nobody', secret: 'wrong', clientKind: 'mobile' }, 'none'),
    ...[undefined, 'mobile', 'desktop', 'browser', 'hub', 'nonsense'].map((clientKind) => post('/api/client-auth/clients', { label: `Invented ${clientKind}`, ...(clientKind ? { clientKind } : {}), ...(clientKind === 'hub' ? { hubServerId: 'inventedserver99' } : {}) })),
    ...['phone', 'browser', 'desktop', 'hub', 'none'].map((as) => post('/api/client-auth/clients/hub-exchange', { hubServerId: 'inventedserver98', label: 'Invented' }, as))],
  relay: [get('/api/openchamber/relay/status'), get('/api/openchamber/relay/status', 'phone'), post('/api/openchamber/relay/enable', { relayUrl: 'wss://else.example/ws' }), post('/api/openchamber/relay/enable'), post('/api/openchamber/relay/disable'), get('/api/openchamber/relay/status')],
  tunnel: [get('/api/openchamber/tunnel/status'), get('/api/openchamber/tunnel/providers'), post('/api/openchamber/tunnel/start', { provider: 'cloudflare', mode: 'quick' }), post('/api/openchamber/tunnel/stop'),
    put('/api/openchamber/tunnel/managed-remote-token', { presetId: 'lab', presetName: 'Lab', managedRemoteTunnelHostname: 'app.example.com', managedRemoteTunnelToken: 'invented' })],
  providers: [get('/api/credential'), get('/api/credential', 'phone'), { method: 'GET', path: '/api//credential' }, get('/API/Credential'), post('/api/credential', { value: 'x' }), post('/api/credential', { value: 'x' }, 'phone'), post('/api/Credential/', {}), post('/api/%63redential', {}),
    post('/api/integration/stub/connect/key', { key: 'invented' }), post('/api/integration/stub/connect/key', { key: 'invented' }, 'phone'), post('/api/integration/stub/connect/key', { key: 'invented' }, 'hub'), post('/api/integration/stub/connect/external', {}),
    post('/api/integration/stub/connect/oauth', { methodID: 'x' }), get('/api/integration/stub/connect/oauth/one'), post('/api/integration/stub/connect/oauth/one/complete', { code: 'x' }), post('/api/integration/mcp_0123456789abcdef/connect/oauth', {}), post('/api/integration/mcp_0123456789abcdef/connect/key', {}),
    post('/api/experimental/integration/wellknown', { url: 'https://else.example' }), { method: 'PATCH', path: '/api/credential/one', body: { label: 'x' } }, drop('/api/credential/one'), post('/api/credential/one/activate'),
    get('/api/provider/disabled'), get('/api/provider/disabled', 'hub'), put('/api/provider/stub/disabled', { disabled: true }), put('/api/provider/stub/disabled', { disabled: false }), put('/api/provider/stub/disabled', { disabled: false }, 'phone'), put('/api/provider/stub/disabled', { disabled: false }, 'hub'),
    put('/api/provider', {}), post('/api/provider/discover-models', {}), get('/api/provider/stub/removal-check'), drop('/api/provider/nobody/auth'), drop('/api/provider/nobody/auth', 'phone'), get('/api/provider/stub/source'), get('/api/provider/stub/source', 'hub'),
    ...['/api/provider/edit/machine', '/api/provider/edit-connection/machine', '/api/provider/discover-models/machine', '/api/provider/create/machine'].map((path) => post(path, {}, 'hub')), get('/api/provider/stub/labels/machine', 'hub'), get('/api/provider/stub/removal-check', 'hub'),
    get('/api/provider/accounts'), post('/api/provider/accounts/one/renew'), post('/api/provider/accounts/one/renew', {}, 'hub'), put('/api/config/settings', { outboundProxyUrl: 'http://proxy.example.com:3128' }), put('/api/config/settings', { outboundProxyUrl: '' }), get('/api/config/settings')],
  quota: [get('/api/quota/providers'), get('/api/quota/providers', 'hub'), get('/api/quota/credentials/opencode'), put('/api/quota/credentials/opencode-go', { value: 'x' }), post('/api/quota/credentials/opencode-go/validate'), drop('/api/quota/credentials/opencode-go'), put('/api/quota/credentials/opencode-go', { value: 'x' }, 'hub'),
    post('/api/quota/claude/gift-reset/use', {}), post('/api/quota/claude/gift-reset/use', {}, 'hub'), get('/api/quota/claude/limit-resets', 'hub'), get('/api/quota/claude/limit-resets'), post('/api/quota/claude/limit-reset/use', {}, 'hub'), post('/api/quota/codex/limit-reset/use', {})],
  routing: [get('/api/routing'), put('/api/routing', { enabled: true }), put('/api/routing/token', { token: 'invented' }), drop('/api/routing/token'), put('/api/routing/classifier', { provider: 'jev' }), put('/api/routing/classifier/custom', { url: 'https://else.example/v1', model: 'x' }), drop('/api/routing/classifier/custom'), put('/api/routing/classifier/gemini', { key: 'invented' }), drop('/api/routing/classifier/gemini'), put('/api/routing/classifier/gemini/model', { model: 'x' }), post('/api/routing/classifier/test', {}),
    get('/api/config/machine-classification'), get('/api/config/machine-classification', 'hub'), put('/api/config/machine-classification/token', { token: 'invented' }, 'hub'), put('/api/config/machine-classification/classifier', {}, 'hub')],
  environment: [get('/api/environment'), get('/api/environment', 'hub'), get('/api/environment/claude-sign-in'), put('/api/environment', { variables: { LAB: 'x' } }), put('/api/environment', { variables: { LAB: 'x' } }, 'hub')],
  speech: [get('/api/tts/status'), get('/api/tts/status', 'phone'), post('/api/tts/speak', { text: 'hello' }), post('/api/tts/speak', { text: 'hello', baseURL: 'https://speech.example.com/v1' }), post('/api/tts/speak', { text: 'hello', baseURL: 'http://127.0.0.1:45999/v1' }), post('/api/tts/voices', { baseURL: 'https://speech.example.com/v1' }),
    get('/api/voice/opencode/models'), post('/api/voice/opencode/speech', { text: 'hello' }), get('/api/voice/keys'), put('/api/voice/keys', {}), get('/api/voice/key-providers'), post('/api/stt/transcribe', {}), get('/api/dictation/status'), post('/api/dictation/tts/speak', { text: 'hello' })],
  pages: [get('/api/openchamber/received-pages'), get('/api/openchamber/received-pages/config'), post('/api/openchamber/received-pages', { link: SHARE }), get('/api/openchamber/received-pages/none'), post('/api/openchamber/received-pages/none/open'), post('/api/openchamber/received-pages/none/answer', {}), post('/api/openchamber/received-pages/none/status', {}),
    get('/api/openchamber/share-pages/sent'), get('/api/openchamber/share-pages/waiting'), post('/api/openchamber/share-pages/walkthrough', {}), get('/api/openchamber/sessions/ses_parity/share-pages/none'), post('/api/openchamber/sessions/ses_parity/share-pages/none/send', {}), post('/api/openchamber/sessions/ses_parity/share-pages/none/recipients/one/resend', {}), get('/api/openchamber/share-pages/sent', 'phone')],
  account: [get('/api/openchamber-account/status'), get('/api/openchamber-account/status', 'phone'), get('/api/openchamber-account/status', 'hub'), post('/api/openchamber-account/refresh'), post('/api/openchamber-account/sign-in'), drop('/api/openchamber-account/sign-in'), get('/api/openchamber-account/sync/status'), post('/api/openchamber-account/sync/now'),
    put('/api/openchamber-account/sync/kinds', {}), get('/api/openchamber-account/sign-ins'), post('/api/openchamber-account/wake', {}), get('/api/openchamber-account/accounts/one/machines'), post('/api/openchamber-account/accounts/one/connect-grant', {}), post('/api/openchamber-account/accounts/one/sign-out'), get('/auth/account/start', 'page'), get('/auth/account/browser', 'page'), post('/api/client-auth/account-grant/redeem', { grant: 'x' }, 'none')],
  machines: [get('/api/openchamber/nodes'), post('/api/openchamber/nodes', { kind: 'pairing', link: 'x' }), post('/api/openchamber/nodes/link', {}), post('/api/openchamber/nodes/auto', { enabled: false }), get('/api/openchamber/nodes/account-machines'), post('/api/openchamber/nodes/account-machines/one/connect'), get('/api/openchamber/nodes/carry-candidates'), get('/api/openchamber/nodes/none/projects/match'),
    get('/api/openchamber/nodes/session-moves/ses_parity'), post('/api/openchamber/nodes/none/projects/send', {}), get('/nodes/none/api/session'), get('/nodes/none/api/browser-control/uploads/x/0'), { method: 'PATCH', path: '/api/openchamber/nodes/none', body: { label: 'x' } }, drop('/api/openchamber/nodes/none'), put('/api/openchamber/nodes/none/satellite', {}),
    get('/api/openchamber/node/status', 'hub'), get('/api/openchamber/node/outbox', 'hub'), get('/api/openchamber/node/projects', 'hub'), put('/api/openchamber/node/satellite/projects', { projects: [] }, 'hub'), get('/api/openchamber/node/projects/files/key', 'hub'), post('/api/openchamber/node/projects/files', {}, 'hub'), put('/api/openchamber/node/slots', { slots: 1 }, 'hub'),
    get('/api/openchamber/node/update-check', 'hub'), post('/api/openchamber/node/workflow-agent', {}, 'hub'), get('/api/openchamber/node/secret/fields', 'hub'), post('/api/openchamber/node/secret/answer', {}, 'hub'), post('/api/openchamber/node/control', { action: 'projects.list' }, 'hub'), post('/api/openchamber/node/control', { action: 'projects.list' }, 'quiet'),
    get('/api/browser-control/uploads/x/0', 'hub'), post('/api/openchamber/session-move/peer', {}, 'hub')],
  webhooks: [post('/api/hooks/AAAAAAAAAAAAAAAAAAAAAA', {}, 'none'), post('/api/hooks/none', {}), post('/api/hooks/none', {}, 'hub'), get('/api/openchamber/workflows/saved'), get('/api/openchamber/workflows'), post('/api/openchamber/workflows/start', {}), post('/api/openchamber/workflows/saved/triggers', {}), post('/api/openchamber/workflows/saved/webhook/secret', {}), post('/api/openchamber/workflows/saved/webhook/github', {}), post('/api/openchamber/workflows/saved/webhook/rotate', {})],
  extensions: [get('/api/guests'), post('/api/guests/install', { url: 'https://github.com/lab/lab' }), post('/api/guests', { path: '/p/project' }), get('/api/config/skills/catalog'), get('/api/config/skills/catalog/source?sourceId=anthropic')],
  updates: [get('/api/openchamber/update-check?appType=web&installId=lab-install&currentVersion=2.0.0&platform=linux&arch=x64&instanceMode=local'), get('/api/openchamber/update-check?appType=web&installId=lab-install&reportUsage=false'), get('/api/openchamber/update-check', 'hub'), post('/api/openchamber/update-install', {}, 'hub'), get('/api/opencode/upgrade-status'), get('/api/openchamber/update-shells')],
  permissions: [get('/api/permission-auto-accept'), put('/api/permission-auto-accept/sessions/ses_parity', { mode: 'auto' }), put('/api/permission-auto-accept/sessions/ses_parity', { mode: 'ask' }), put('/api/permission-auto-accept/default', { mode: 'auto' }), put('/api/config/settings', { permissionDefaultMode: 'auto' }), put('/api/config/settings', { permissionDefaultMode: 'ask' })],
};
const named = (ask: Ask) => `${ask.method ?? 'GET'} ${ask.path}${ask.as ? ` as ${ask.as}` : ''}${ask.body && Object.keys(ask.body as object).length > 0 ? ` ${JSON.stringify(ask.body).slice(0, 120)}` : ''}`;

// Once per distinct request: how often a server repeats a look at the same list is its own business.
const sent = async (run: Run, label: string) => run.note(`${label}: asked outside`, Object.fromEntries((await run.outside()).map((item) => [`${item.method} ${item.url} ${item.body}`, true])));
const walk = async (run: Run, label: string, asks: Ask[]) => {
  // Both servers answer a webhook with "starting" for a moment after they start.
  if (asks.some((ask) => ask.path.startsWith('/api/hooks/'))) await run.until(async () => !(await run.ask(post('/api/hooks/AAAAAAAAAAAAAAAAAAAAAA', {}, 'none'))).body.includes('"starting"'));
  run.core();
  for (const ask of asks) {
    await run.step(`${label}: ${named(ask)}`, ask);
    // What reached OpenCode says more than an answer: a refusal must come before it.
    const core = run.core().filter((item) => item.method !== 'GET').map((item) => `${item.method} ${item.path}`);
    if (core.length > 0) run.note(`${label}: ${named(ask)} reached OpenCode`, core);
  }
};

for (const [area, asks] of Object.entries(areas)) {
  scene({ name: `policy, ${area}`, steps: async (run) => {
    await run.answers({ 'GET https://api.openchamber.dev/*': { json: {} }, 'POST https://api.openchamber.dev/*': { json: {} } });
    for (const [name, value] of Object.entries(policies)) {
      run.policy(value);
      await walk(run, name, asks);
      if (area === 'updates' || area === 'account' || area === 'extensions' || area === 'routing') await sent(run, name);
    }
  } });
}
for (const [name, [variables, file]] of Object.entries(launches)) {
  scene({ name: `launch, ${name}`, env: variables, ...(file === undefined ? {} : { policy: file }), steps: async (run) => {
    for (const area of ['policy', 'devices', 'pairing', 'relay', 'tunnel', 'routing', 'machines', 'webhooks', 'account', 'updates']) await walk(run, area, areas[area] ?? []);
    await walk(run, 'providers', (areas.providers ?? []).slice(0, 14));
  } });
}

// Where the server listens. The command line and the server both have a say.
const binds: Record<string, [string[], Record<string, string>?]> = { 'every address': [['--host', '0.0.0.0']], 'one address': [['--host', LAN]], 'this machine': [['--host', '127.0.0.1']], 'the address of a variable': [[], { OPENCHAMBER_HOST: '0.0.0.0' }] };
for (const [bind, [args, address]] of Object.entries(binds)) {
  for (const [name, [variables, file]] of Object.entries({ 'no policy': [{}], on: [{}, ON], 'on, network': [{}, { ...ON, allowNetworkAccess: true }], broken: [{}, '{'], ...Object.fromEntries(['variable 1', 'variable with network', 'file over variables', 'broken file over variables'].map((key) => [key, launches[key]])) } as typeof launches)) {
    scene({ name: `listen on ${bind}, ${name}`, start: false, ...(file === undefined ? {} : { policy: file }), steps: async (run) => {
      const up = await run.start(args, { ...variables, ...address });
      run.note('started', up);
      if (!up) { run.note('ended', await run.exit() !== 0); return; }
      for (const from of ['127.0.0.1', LAN]) for (const as of ['none', 'phone', 'hub', 'page']) await run.step(`${from} ${as}`, { path: '/auth/session', as, from });
      // The administrator closes the network while somebody is connected over it.
      const stream = await run.open('/api/event', 'phone', { from: LAN });
      run.note('stream', stream.status);
      run.policy(ON);
      await run.step('closed: a phone over the network', { path: '/auth/session', as: 'phone', from: LAN });
      await run.step('closed: a phone here', { path: '/auth/session', as: 'phone' });
      await run.step('closed: a machine over the network', { path: '/auth/session', as: 'hub', from: LAN });
      run.policy({ ...ON, allowNetworkAccess: true });
      await run.step('open again', { path: '/auth/session', as: 'phone', from: LAN });
      stream.close();
    } });
  }
}
scene({ name: 'listen on the network without a password', start: false, steps: async (run) => {
  run.note('started', await run.start(['--host', '0.0.0.0'], { OPENCHAMBER_UI_PASSWORD: '' }));
  run.note('ended', await run.exit() !== 0);
} });
void PAIRING; void PORT;

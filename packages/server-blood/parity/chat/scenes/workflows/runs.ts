// Workflows: proposed, approved, run, stopped, resumed, and started by events.
import { createCipheriv, createECDH, createHash, hkdfSync } from 'node:crypto';
import { IDENTITY } from '../../../fixtures.ts';
import { account, repository, signedIn, url } from '../../../scm/build.ts';
import { graphql, summary, world } from '../../../scenes/scm-github.ts';
import type { Json } from '../../../model.ts';
import type { Ask, Scene, Step } from '../../play.ts';
import { CLOCK, S, T, at, chat, end, roles, sent, tool, wait } from './kit.ts';

// Until the runs wait for somebody or are over.
const quiet: Step = { runs: 'quiet' };
const project = '%2Fp%2Fproject';
const base = '/api/openchamber/workflows';
const code = (name: string, body: string, meta = '') => `export const meta = { name: '${name}', description: 'One sentence', phases: ['Work']${meta} }\n${body}\n`;
const ONE = code('one', "return await agent('Say one', { label: 'First' })");
const TWO = code('two', "const a = await agent('Say one', { id: 'a' })\nconst b = await agent('Say two after ' + a, { id: 'b' })\nreturn { a, b }");
const BOTH = code('both', "return await parallel([() => agent('Left'), () => agent('Right')])");
const PLAIN = code('plain', "log('Started')\nphase('Work')\nconst n = step('add', () => 1 + 1)\nreturn { n, args }");
const ASK_ONE = "const answer = await ask('Which way?', { choices: ['Left', 'Right'] })\nreturn answer";
const ASKS = code('asks', ASK_ONE);
const SHAPE = code('shape', "return await agent('Count', { schema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] } })");
const THROWS = code('throws', "log('Before')\nthrow new Error('No luck')");
const A1 = 'ses_stub00000001';
const A2 = 'ses_stub00000002';
const run = (script: string, more: Record<string, Json> = {}): Ask => tool('workflow.run', { script, ...more }, { keep: { run: 'data.runId' } });
const act = (action: string, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path: `${base}/{{run}}/${action}`, body: {}, ...more });
const detail: Ask = { path: `${base}/{{run}}` };
const agentOf = (key: string): Ask => ({ path: `${base}/{{run}}/agents/${key}` });
const listed: Ask = { path: `${base}?sessionId=${S}` };
const status = tool('workflow.status', { runId: '{{run}}' });
const result = tool('workflow.result', { runId: '{{run}}' });
const post = (path: string, body: Json, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path: `${base}${path}`, body, ...more });
const saved: Ask = { path: `${base}/saved?directory=${project}` };
const file = (name: string) => `project/.openchamber/workflows/${name}.js`;
const go = (script: string, more: Record<string, Json> = {}): Step[] => [run(script, more), act('approve')];
// Certificates of the stand-in for public services are of today. Activity of a folder belongs to the group of Git.
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `run-${id}`, bundled: true, skip: ['^opencode\\.managed\\.json$'], clock: more.world ? true : CLOCK, chats: [chat()], flows: true, steps: [...steps, quiet], ...more, quiet: ['source-control\\.activity', 'settings-changed', ...(more.quiet ?? [])], settings: { agentWorkflowToolEnabled: true, ...more.settings } });
// The panel turns a file on in the version it showed.
const allow = (name: string, enabled = true): Ask[] => [...(enabled ? [{ ...saved, keep: { mark: 'workflows.0.fingerprint' } }] : []), post('/saved/triggers', { directory: '/p/project', name, enabled, ...(enabled ? { fingerprint: '{{mark}}' } : {}) })];
// The relay is asked when the switch goes on. What it said shows a moment later.
const hooked: Ask = { ...saved, till: '"relay(Url|Error)":"', keep: { hook: 'workflows.0.webhook.directPath', secret: 'workflows.0.webhook.secret' } };
const hook = (body: Json, sign?: Ask['sign'], headers: Record<string, string> = {}): Ask => ({ method: 'POST', path: '{{hook}}', as: 'none', body, headers, ...(sign ? { sign } : {}) });
const onHook = (provider: string, more = '') => code('hooked', 'return args.trigger', `, triggers: [{ webhook: '${provider}'${more} }]`);
const github: Ask['sign'] = ({ secret, body, hmac }) => ({ 'x-hub-signature-256': `sha256=${hmac(secret('secret'), body)}` });
const pushed = (delivery: string, event = 'pull_request', more: Record<string, string> = {}) => ({ 'x-github-event': event, 'x-github-delivery': delivery, ...more });
const secretOf = (value: string) => post('/saved/webhook/secret', { directory: '/p/project', name: 'hooked', secret: value });
const seconds = (now: number) => String(Math.floor(now / 1000));
// What each service sends, signed as it signs: right, with a wrong key, without a signature, and with an old time.
const service = (provider: string, key: string, body: Json | ((now: number) => Json), sign: NonNullable<Ask['sign']>, headers: Record<string, string> = {}): Scene =>
  scene(`hook-${provider}`, [...allow('hooked'), hooked, ...(key ? [hook(body as Json, sign, headers), secretOf(key)] : []), hook(body as Json, sign, headers), quiet, hook(body as Json, sign, headers), quiet, hook(body as Json, undefined, headers), quiet,
    hook(body as Json, (given) => Object.fromEntries(Object.entries(sign(given)).map(([name, value]) => [name, value.replace(/.$/, (last) => (last === '0' ? '1' : '0'))])), headers), quiet,
    hook(body as Json, (given) => sign({ ...given, now: given.now - 600_000 }), headers), quiet, listed, saved, { path: `${base}?directory=${project}` }], { files: { [file('hooked')]: onHook(provider) } });

const hub = { ...repository({ origin: url('github') }), ...signedIn([['github', account('github', 9)]]) };
const comment = (body: string): Json => ({ action: 'created', issue: { number: 4 }, comment: { body, html_url: 'https://github.com/acme/widget/issues/4#issuecomment-6' }, repository: { full_name: 'acme/widget', html_url: 'https://github.com/acme/widget' } });
const contexts = (state: string) => ({ nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ __typename: 'StatusContext', context: 'ci', state, targetUrl: null, description: null, createdAt: '2026-01-01T00:00:00Z' }] } } } }] });
const pull = (state: string) => { const data = { a0: { pullRequest: { ...summary, commits: contexts(state) }, queueRemoval: { timelineItems: { nodes: [] } } } }; return { ...world, ...graphql({ 'a0:': { data }, 'a0 ': { data } }) } as NonNullable<Scene['world']>; };
const { crv, kty, x: hostX, y: hostY } = IDENTITY.signingKey.publicJwk;
const host = createHash('sha256').update(JSON.stringify({ crv, kty, x: hostX, y: hostY })).digest('base64url');
const HOOK = 'RelayedHook_0123456789'.slice(0, 22);
const RELAYED = code('hooked', 'return args.trigger', ", triggers: [{ webhook: 'generic' }]");
const registered: Ask = post('/saved/webhook/github', { directory: '/p/project', name: 'hooked' });
const cut = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
const mailbox = (script: string, secret: Json = null): Record<string, Json> => {
  const row = { key: cut('/p/project\0hooked'), directory: '/p/project', name: 'hooked' };
  return { 'data/relay-identity.json': IDENTITY as unknown as Json, 'data/workflow-triggers.json': { version: 1, workflows: [{ ...row, approved: createHash('sha256').update(script).digest('hex'), queue: [] }] },
    'data/workflow-webhooks.json': { version: 1, hooks: [{ ...row, id: HOOK, secret, createdAt: 1772445000000, log: [], seen: {} }] } };
};
// An event as the relay seals it for the key of this computer.
const letter = (id: string, body: string, aad = id): Json => {
  const own = createECDH('prime256v1');
  own.setPrivateKey(createHash('sha256').update(`letter ${id}`).digest());
  const { x, y } = IDENTITY.encryptionKey.publicJwk;
  const shared = own.computeSecret(Buffer.concat([Buffer.from([4]), Buffer.from(x ?? '', 'base64url'), Buffer.from(y ?? '', 'base64url')]));
  const raw = own.getPublicKey(), iv = Buffer.alloc(12, 7), head = Buffer.from(JSON.stringify({ v: 1, receivedAt: 1772445600000, headers: { 'content-type': 'application/json', 'x-plain': 'seen' } }));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hkdfSync('sha256', shared, raw, 'openchamber-hook-v1', 32)), iv);
  cipher.setAAD(Buffer.from(`${host}.${HOOK}.${aad}`));
  return { id, hookId: HOOK, receivedAt: 1772445600000, blob: Buffer.concat([Buffer.from([1]), raw, iv, cipher.update(Buffer.concat([size, head, Buffer.from(body)])), cipher.final(), cipher.getAuthTag()]).toString('base64url') };
};
const relayed = { 'POST https://relay.example.com/h/sync': { json: { pending: {}, dropped: {} } } };
const letters = [letter('m1', '{"from":"relay"}'), letter('m2', '{"from":"someone else"}', 'other')];

export const scenes: Scene[] = [
  scene('checks', [...[ONE, '', 'x', code('bad name!', 'return 1'), 'return 1', code('one', 'return ('), code('one', "import fs from 'fs'"), code('one', 'return missing()'), code('one', 'return 1', ", args: { prs: { type: 'array', items: 'number', required: true } }"), code('one', 'return 1', ', strange: 1'), code('one', 'const x: number = 1\nreturn x'), code('one', 'return Date.now()'), code('one', 'return 1', ", triggers: [{ cron: 'soon' }]"), code('one', 'return 1', ", triggers: [{ cron: '0 9 * * 1-5', timezone: 'Europe/Kyiv' }], concurrency: 2")].map((script) => tool('workflow.check', { script })),
    tool('workflow.check', {}), tool('workflow.check', { name: 'missing' }), tool('workflow.check', { name: 'saved' }), tool('workflow.check', { name: 'saved', script: ONE })], { files: { [file('saved')]: code('saved', 'return 1') } }),
  scene('callers', [run(ONE), ...roles.flatMap((as): Ask[] => [{ ...listed, as }, { ...saved, as }, { ...detail, as }, { ...act('missing'), as }, { ...post('/start', {}), as }, { ...post('/saved/webhook/github', {}), as }, { method: 'POST', path: '/api/hooks/missing', body: {}, as }]), act('approve', { as: 'device' }), sent('/prompt'), act('stop', { as: 'device' }), quiet]),
  scene('refuses', [{ path: base }, { path: `${base}?sessionId=missing` }, { path: `${base}?directory=/p/missing` }, { path: `${base}/saved` }, { path: `${base}/saved?directory=/p/missing` }, { path: `${base}/missing` }, { path: `${base}/wf_missing0000` }, { path: `${base}/wf_missing0000/agents/a` }, { method: 'DELETE', path: `${base}/wf_missing0000` },
    ...['approve', 'decline', 'stop', 'resume', 'strange'].map((action) => post(`/wf_missing0000/${action}`, {})), post('/wf_missing0000/answer', {}), post('/wf_missing0000/answer', { key: 'a', choice: 'b' }), post('/wf_missing0000/rerun', {}), post('/wf_missing0000/rerun', { scriptDirectory: 4 }),
    ...([{}, { directory: '/p/project' }, { directory: '/p/project', name: 'missing' }, { directory: ' ', name: 'x' }, { directory: '/p/project', name: '../x' }] as Json[]).flatMap((body) => [post('/start', body), post('/saved/triggers', body), post('/saved/webhook/rotate', body), post('/saved/webhook/secret', body), post('/saved/webhook/github', body)]),
    { method: 'POST', path: `${base}/start`, raw: '{' }, post('/saved/webhook/secret', { directory: '/p/project', name: 'x', secret: 'short' }), tool('workflow.status', {}), tool('workflow.status', { runId: 'x' }), tool('workflow.result', { runId: 'wf_missing0000' }), tool('workflow.advance', { runId: 'wf_missing0000' }), tool('workflow.run', {}), tool('workflow.list')]),
  scene('approved', [run(ONE), listed, detail, status, result, act('resume'), act('approve'), sent('/prompt'), detail, status, act('approve'), { method: 'DELETE', path: `${base}/{{run}}` }, end('One.', A1), sent(`${S}/prompt`), quiet, detail, agentOf('1'), agentOf(A1), status, result, tool('workflow.result', { runId: '{{run}}', agent: A1 }), tool('workflow.result', { runId: '{{run}}', agent: 'x' }), tool('workflow.status', { runId: '{{run}}' }, { from: T }), act('resume'), act('stop'), { method: 'DELETE', path: `${base}/{{run}}` }, detail, listed]),
  scene('declined', [run(ONE), act('decline'), quiet, detail, act('approve'), act('decline'), act('resume'), { method: 'POST', path: `${base}/{{run}}/rerun`, body: {}, keep: { run: 'runId' } }, sent('/prompt'), quiet, detail, listed]),
  scene('plain', [...go(PLAIN, { args: { a: 1 } }), quiet, detail, result, ...go(PLAIN, { args: '{"b":2}' }), quiet, result, run(PLAIN, { args: 'soon' }), run(PLAIN, { args: [1] }), listed]),
  scene('two-in-turn', [...go(TWO), sent('/prompt'), end('One.', A1), { until: { sent: '/prompt', times: 2 } }, detail, end('Two.', A2), sent(`${S}/prompt`), quiet, detail, result]),
  scene('two-at-once', [...go(BOTH), { until: { sent: '/prompt', times: 2 } }, quiet, end('Second.', A2), quiet, detail, end('First.', A1), sent(`${S}/prompt`), quiet, detail, result], { order: ['Left', 'Right'] }),
  scene('schema', [...go(SHAPE), sent('/prompt'), tool('workflow.answer', { answer: { n: 'x' } }, { from: A1 }), tool('workflow.answer', {}, { from: A1 }), tool('workflow.answer', { answer: { n: 4 } }, { from: A1 }), tool('workflow.answer', { answer: { n: 4 } }), end('Told.', A1), sent(`${S}/prompt`), quiet, result]),
  // An answer may miss its shape twice, a third miss fails the agent.
  scene('schema-third-try', [...go(SHAPE), sent('/prompt'), end('No idea.', A1), sent('/prompt'), end('{"n":"x"}', A1), sent('/prompt'), end('{"n":5}', A1), quiet, detail, result]),
  scene('schema-never-fits', [...go(SHAPE), sent('/prompt'), end('No idea.', A1), sent('/prompt'), end('Still none.', A1), sent('/prompt'), end('{}', A1), quiet, detail, result]),
  scene('agent-fails', [...go(ONE), sent('/prompt'), { opencode: { do: 'end', id: A1, outcome: 'failed', reason: 'The model is gone' } }, sent(`${S}/prompt`), quiet, detail, result, act('resume'), quiet, detail]),
  scene('script-throws', [...go(THROWS), sent(`${S}/prompt`), quiet, detail, result, act('resume'), quiet, detail]),
  scene('stopped-and-resumed', [...go(TWO), sent('/prompt'), end('One.', A1), { until: { sent: '/prompt', times: 2 } }, act('stop'), quiet, detail, act('stop'), act('resume'), quiet, detail, act('resume'), end('Two.', 'ses_stub00000003'), quiet, detail, result]),
  scene('stopped-by-the-agent', [run(ONE), tool('workflow.stop', { runId: '{{run}}' }), run(ONE), act('approve'), sent('/prompt'), tool('workflow.stop', { runId: '{{run}}' }), quiet, detail, tool('workflow.resume', { runId: '{{run}}' }), quiet, detail]),
  scene('asks', [...go(ASKS), quiet, wait(1500), detail, listed, post('/{{run}}/answer', { key: 'nope', choice: 'Left' }), post('/{{run}}/answer', { key: 'ask-1', choice: 'Up' }), { ...detail, keep: { key: 'questions.0.key' } }, post('/{{run}}/answer', { key: '{{key}}', choice: 'Up' }), post('/{{run}}/answer', { key: '{{key}}', choice: 'Left', note: 'Go' }), sent(`${S}/prompt`), quiet, detail, post('/{{run}}/answer', { key: '{{key}}', choice: 'Right' }), result]),
  // No chat hears this run, so its question goes to the person as a notification.
  scene('asks-without-a-chat', [...allow('hooked'), hooked, hook({ n: 1 }, undefined, {}), quiet, wait(6500), { path: `${base}?directory=${project}`, keep: { run: 'runs.0.id', key: 'runs.0.questions.0.key' } }, { restart: 'stop' }, quiet, wait(6500), post('/{{run}}/answer', { key: '{{key}}', choice: 'Left' }), quiet, wait(700), detail],
    { files: { [file('hooked')]: code('hooked', ASK_ONE, ", triggers: [{ webhook: 'generic' }]") }, settings: { nativeNotificationsEnabled: true, notificationMode: 'always' } }),
  scene('asks-across-a-restart', [...go(ASKS), quiet, { restart: 'kill' }, { runs: 'quiet', say: 'OpenChamber restarted[^]*Parked until' }, { ...detail, keep: { key: 'questions.0.key' } }, post('/{{run}}/answer', { key: '{{key}}', note: 'Neither' }), sent(`${S}/prompt`), quiet, detail, result], { quiet: ['page-waiting'] }),
  scene('awaits-across-a-restart', [run(ONE), { restart: 'stop' }, listed, detail, act('approve'), sent('/prompt'), end('One.', A1), sent(`${S}/prompt`), quiet, detail]),
  scene('killed-in-the-middle', [...go(TWO), sent('/prompt'), end('One.', A1), { until: { sent: '/prompt', times: 2 } }, { restart: 'kill' }, { runs: 'quiet', say: 'continues where it was[^]*#1 a:' }, detail, end('Two.', A2), sent(`${S}/prompt`), quiet, detail, result], { unturned: true, deaf: true }),
  scene('ended-while-stopped', [...go(ONE), sent('/prompt'), quiet, { restart: 'stop' }, quiet, detail, end('One.', A1), sent(`${S}/prompt`), quiet, detail, result, { restart: 'stop' }, quiet, detail], { unturned: true }),
  scene('saves', [tool('workflow.save', { script: PLAIN }), { look: file('plain') }, tool('workflow.save', { script: PLAIN }), tool('workflow.save', { script: PLAIN, overwrite: true }), tool('workflow.save', {}), tool('workflow.list'), saved, tool('workflow.run', { name: 'plain', args: { a: 1 } }, { keep: { run: 'data.runId' } }), act('approve'), quiet, detail, post('/start', { directory: '/p/project', name: 'plain', args: { z: 1 } }, { keep: { run: 'runId' } }), quiet, detail,
    post('/start', { directory: '/p/project', name: 'plain', sessionId: S }, { keep: { run: 'runId' } }), quiet, detail, post('/{{run}}/rerun', { args: { again: true } }, { keep: { run: 'runId' } }), quiet, detail, { path: `${base}?directory=${project}` }, { path: `${base}?directory=${project}&directory=%2Fp%2Fother` }]),
  scene('turned-off', [run(ONE), { method: 'PUT', path: '/api/config/settings', body: { agentWorkflowToolEnabled: false }, aside: true }, run(ONE), act('approve'), saved, listed]),
  scene('without-approval', [run(PLAIN), quiet, detail], { settings: { agentWorkflowAutoApprove: true } }),
  scene('by-the-clock', [saved, at('2026-03-02T10:04:52Z'), ...allow('tick', true), saved, wait(14_000), saved, { path: `${base}?directory=${project}` }, { restart: 'stop', clock: '2026-03-02T10:09:50Z' }, wait(14_000), { path: `${base}?directory=${project}` }, { restart: 'stop', clock: '2026-03-02T10:31:00Z' }, quiet, { path: `${base}?directory=${project}` }, ...allow('tick', false), at('2026-03-02T10:34:55Z'), wait(8000), saved, { path: `${base}?directory=${project}` }], { files: { [file('tick')]: code('tick', 'return args.trigger', ", triggers: [{ cron: '*/5 * * * *' }]") } }),
  scene('clock-and-a-changed-file', [at('2026-03-02T10:04:54Z'), ...allow('tick'), { put: file('tick'), text: code('tick', 'return 5', ", triggers: [{ cron: '*/5 * * * *' }]") }, saved, wait(8000), saved, { path: `${base}?directory=${project}` }, { put: file('tick'), text: null }, saved, ...allow('tick')], { files: { [file('tick')]: code('tick', 'return 4', ", triggers: [{ cron: '*/5 * * * *' }]") } }),
  scene('every-minute', [at('2026-03-02T10:04:54Z'), ...allow('tick'), wait(70_000), quiet, saved, { path: `${base}?directory=${project}` }], { files: { [file('tick')]: code('tick', 'return args.trigger.scheduledFor', ", triggers: [{ cron: '* * * * *' }]") } }),
  scene('clock-busy', [at('2026-03-02T10:04:54Z'), ...allow('tick'), sent('/prompt', 20_000), at('2026-03-02T10:09:54Z'), ...allow('tick', false), ...allow('tick'), wait(8000), saved, { path: `${base}?directory=${project}` }, end('One.', A1), quiet, { path: `${base}?directory=${project}` }], { files: { [file('tick')]: code('tick', "return await agent('Work')", ", triggers: [{ cron: '*/5 * * * *' }]") } }),
  scene('hook-github', [hooked, post('/saved/triggers', { directory: '/p/project', name: 'hooked', enabled: true }), ...allow('hooked'), hooked, hook({ action: 'opened', number: 4 }, github, pushed('d1')), quiet, hook({ action: 'opened', number: 4 }, github, pushed('d1')), hook({ action: 'closed' }, github, pushed('d2')), hook({ action: 'opened' }, github, pushed('d3', 'issues')), hook({ zen: 'Hi' }, github, pushed('d4', 'ping')), hook({ action: 'opened' }, undefined, pushed('d5')),
    hook({ action: 'opened' }, () => ({ 'x-hub-signature-256': 'sha256=00' }), pushed('d6')), { ...hook({ action: 'opened', number: 9 }, github, { ...pushed('d7'), authorization: 'Bearer x', 'x-api-key': 'hidden', 'x-plain': 'seen' }) }, quiet, { method: 'POST', path: '{{hook}}', as: 'none', raw: 'payload=%7B%22action%22%3A%22opened%22%7D', type: 'application/x-www-form-urlencoded', sign: github, headers: pushed('d8') }, { method: 'GET', path: '{{hook}}', as: 'none' }, quiet, saved, { path: `${base}?directory=${project}` }, { restart: 'kill' }, quiet, wait(4000), hook({ action: 'opened', number: 4 }, github, pushed('d1')),
    post('/saved/webhook/github', { directory: '/p/project', name: 'hooked' }), { method: 'POST', path: `${base}/saved/webhook/rotate`, body: { directory: '/p/project', name: 'hooked' } }, hook({ action: 'opened' }, github, pushed('d9')), hooked, hook({ action: 'opened' }, github, pushed('d9')), ...allow('hooked', false), hook({ action: 'opened' }, github, pushed('d10')), saved], { files: { [file('hooked')]: onHook('github', ", events: ['pull_request.opened']") } }),
  scene('hook-and-a-changed-file', [...allow('hooked'), hooked, { put: file('hooked'), text: onHook('github', ', readOnly: true') }, hook({ action: 'opened' }, github, pushed('d1')), saved, ...allow('hooked'), hook({ action: 'opened' }, github, pushed('d2')), quiet, saved], { files: { [file('hooked')]: onHook('github') } }),
  scene('hook-busy', [...allow('hooked'), hooked, ...['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8'].map((id) => hook({ action: id }, github, pushed(id))), sent('/prompt'), { ...saved, till: '(?=.*relayError":")(?=.*"queued":7)' }, { restart: 'kill' }, { path: `${base}?directory=${project}`, till: 'goes on|the run continues' }, { ...saved, till: '(?=.*relayError":")(?=.*"queued":7)' }, end('One.', A1), sent('/prompt'), { ...saved, till: '(?=.*relayError":")(?=.*"queued":6)' }, { path: `${base}?directory=${project}`, till: '"state":"completed"' }], { unturned: true, deaf: true, files: { [file('hooked')]: code('hooked', "return await agent('Work')", ", triggers: [{ webhook: 'github' }]") } }),
  scene('hook-too-large', [...allow('hooked'), hooked, { ...hook('x'.repeat(1_100_000), github, pushed('d1')) }, saved], { files: { [file('hooked')]: onHook('github') } }),
  scene('hook-too-many', [...allow('hooked'), hooked, ...Array.from({ length: 64 }, (_, n) => hook({ n }, github, pushed(`d${n}`, 'ping'))), saved], { files: { [file('hooked')]: onHook('github') } }),
  service('gitlab', '', { object_kind: 'merge_request', object_attributes: { action: 'open' } }, ({ secret }) => ({ 'x-gitlab-token': secret('secret') }), { 'x-gitlab-event-uuid': 'u1' }),
  service('sentry', 'sentry-secret', { action: 'created' }, ({ body, now, hmac }) => ({ 'sentry-hook-signature': hmac('sentry-secret', body), 'sentry-hook-timestamp': seconds(now) }), { 'sentry-hook-resource': 'issue', 'request-id': 'r1' }),
  service('stripe', 'whsec_stripe', { id: 'evt_1', type: 'invoice.paid' }, ({ body, now, hmac }) => ({ 'stripe-signature': `t=${seconds(now)},v1=${hmac('whsec_stripe', `${seconds(now)}.${body}`)}` })),
  service('standard', 'whsec_c3RhbmRhcmQta2V5', { type: 'thing.made' }, ({ body, now, hmac }) => ({ 'webhook-timestamp': seconds(now), 'webhook-signature': `v1,${hmac(Buffer.from('c3RhbmRhcmQta2V5', 'base64'), `m1.${seconds(now)}.${body}`, 'base64')}` }), { 'webhook-id': 'm1' }),
  service('linear', 'linear-secret', { type: 'Issue', action: 'create', webhookTimestamp: 1772445620000 }, ({ body, hmac }) => ({ 'linear-signature': hmac('linear-secret', body) }), { 'linear-delivery': 'l1' }),
  service('generic', '', { any: 'thing' }, () => ({})),
  // A comment on GitHub starts a run, and the run answers there. Its own comment does not start it again.
  scene('hook-reply', [...allow('hooked'), hooked, hook(comment('Look at this'), github, pushed('d1', 'issue_comment')), { runs: 'quiet', say: '"state": ?"completed"' }, { path: `${base}?directory=${project}` }, hook(comment('Done\n\n<!-- openchamber-workflow-reply -->'), github, pushed('d2', 'issue_comment')), hook({ action: 'opened' }, github, pushed('d3', 'push')), quiet, { path: `${base}?directory=${project}` }, saved],
    { files: { ...hub, 'data/relay-identity.json': IDENTITY as unknown as Json, [file('hooked')]: code('hooked', "try { const said = await reply('Seen: ' + args.trigger.body.action); return said.url } catch (error) { return error.message }", ", triggers: [{ webhook: 'github' }]") }, settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' } }, world: { ...relayed, 'POST https://api.github.com/repos/acme/widget/issues/4/comments': { status: 201, json: { id: 7, html_url: 'https://github.com/acme/widget/issues/4#issuecomment-7' } } } }),
  scene('hook-reply-refused', [...allow('hooked'), hooked, hook(comment('Look'), github, pushed('d1', 'issue_comment')), { runs: 'quiet', say: '"state": ?"completed"' }, { path: `${base}?directory=${project}` }], { files: { ...hub, 'data/relay-identity.json': IDENTITY as unknown as Json, [file('hooked')]: code('hooked', "try { return await reply('Hi') } catch (error) { return error.message }", ", triggers: [{ webhook: 'github' }]") }, settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' } }, world: { ...relayed, 'POST https://api.github.com/repos/acme/widget/issues/4/comments': { status: 403, json: { message: 'Resource not accessible' } } } }),
  // What services left on the relay while this computer slept, and the address GitHub gets.
  scene('hook-relay', [wait(7000), quiet, saved, { path: `${base}?directory=${project}` }, registered],
    { early: true, quiet: ['workflow-run'], files: { ...hub, ...mailbox(RELAYED), [file('hooked')]: RELAYED }, settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' } }, world: {
      'POST https://relay.example.com/h/sync': { json: { pending: { [HOOK]: 2 }, dropped: { [HOOK]: 1 } } }, 'POST https://relay.example.com/h/collect': { json: { events: letters } }, 'POST https://relay.example.com/h/ack': { json: { ok: true } } } }),
  // GitHub learns the address, learns the new one after a rotation, and gets a new hook when the old one is gone there.
  scene('hook-registered', [wait(2500), registered, saved, registered, post('/saved/webhook/rotate', { directory: '/p/project', name: 'hooked' }), saved, { world: { ...relayed, 'PATCH https://api.github.com/repos/acme/widget/hooks/55': { status: 404, json: { message: 'Not Found' } }, 'POST https://api.github.com/repos/acme/widget/hooks': { status: 201, json: { id: 56 } } } }, registered, { world: { ...relayed, 'PATCH https://api.github.com/repos/acme/widget/hooks/56': { status: 403, json: { message: 'Must have admin rights' } } } }, registered, saved],
    { ready: [{ asked: '/h/sync$' }], files: { ...hub, ...mailbox(onHook('github', ", events: ['pull_request.opened', 'pull_request.closed', 'push']"), 'hush'), [file('hooked')]: onHook('github', ", events: ['pull_request.opened', 'pull_request.closed', 'push']") }, settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' } },
      world: { ...relayed, 'POST https://api.github.com/repos/acme/widget/hooks': { status: 201, json: { id: 55 } }, 'PATCH https://api.github.com/repos/acme/widget/hooks/55': { json: { id: 55 } } } }),
  scene('hook-relay-without-mailbox', [wait(6000), saved, registered], { ready: [{ asked: '/h/sync$' }], files: { ...hub, ...mailbox(RELAYED), [file('hooked')]: RELAYED }, settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' } }, world: { 'POST https://relay.example.com/h/sync': { status: 404, text: 'Not found' } } }),
  // A pull request that changes starts the workflow.
  scene('pull-request', [...allow('follows'), wait(3000), saved, { world: pull('FAILURE') }, wait(34_000), { path: `${base}?directory=${project}` }, saved], { files: { ...hub, [file('follows')]: code('follows', 'return args.trigger', ", triggers: [{ event: 'pr', args: { url: 'https://github.com/acme/widget/pull/3' } }]") }, world: pull('PENDING') }),
  // What happened while the server was away starts the workflow once, and what it already answered does not start it again.
  scene('pull-request-changed-while-stopped', [...allow('follows'), wait(3000), { world: pull('FAILURE') }, { restart: 'stop' }, wait(34_000), { path: `${base}?directory=${project}` }, saved, { restart: 'kill' }, wait(34_000), { path: `${base}?directory=${project}` }, saved, { look: 'data/pr-watch.json' }], { deaf: true, files: { ...hub, [file('follows')]: code('follows', 'return args.trigger', ", triggers: [{ event: 'pr', args: { url: 'https://github.com/acme/widget/pull/3' } }]") }, world: pull('PENDING') }),
  scene('pull-request-answered-before-a-restart', [...allow('follows'), wait(3000), { world: pull('FAILURE') }, wait(34_000), { path: `${base}?directory=${project}` }, { restart: 'stop' }, wait(34_000), { path: `${base}?directory=${project}` }, saved, { look: 'data/pr-watch.json' }], { deaf: true, files: { ...hub, [file('follows')]: code('follows', 'return args.trigger', ", triggers: [{ event: 'pr', args: { url: 'https://github.com/acme/widget/pull/3' } }]") }, world: pull('PENDING') }),
  scene('pull-request-signed-out', [...allow('follows'), wait(3000), saved, ...['off', 'on'].map((word) => allow('follows', word === 'on')).flat(), quiet, saved], { files: { [file('follows')]: code('follows', 'return args.trigger', ", triggers: [{ event: 'pr', args: { url: 'https://github.com/acme/widget/pull/3' } }]") }, world: {} }),
];

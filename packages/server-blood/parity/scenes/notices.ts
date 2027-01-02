// Notices about the agent's turns: what an open window hears, what goes to browsers and phones and
// what is kept about it. Every scene has its own sessions, because the servers remember them.
import { createCipheriv, createHash, hkdfSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { accountPhone, appleKey, identity, pushKey, subscriber, vapidKeys } from '../unseal.ts';

const out: Scene[] = [];
const run = process.env.RUN ?? (Math.floor(Date.now() / 1000) % 1e7).toString(36);
const location = { directory: '/p/project' };
let number = 0;
let event = 0;
const ev = (type: string, data: Record<string, Json>): Json => ({ id: `evt_${run}_${event += 1}`, type, created: Date.now(), location, data });
const project = { id: `path_${Buffer.from('/p/project').toString('base64url')}`, path: '/p/project', label: 'Lab', addedAt: 1700000000000 };
// Recaps and work signs ask OpenCode too. They are off unless a scene is about them.
const quiet = { sessionRecapEnabled: false, sessionSuggestionEnabled: false, sessionWorkEnabled: false, nativeNotificationsEnabled: true };
const settings = (more: Record<string, Json> = {}): Json => ({ projects: [project], activeProjectId: project.id, lastDirectory: '/p/project', vapidKeys, ...quiet, ...more });
// The old server holds on to the last preferences when their file is gone, so every scene writes its own.
const preferences = (more: Record<string, Json> = {}): Json => ({ version: 1, fields: Object.fromEntries(Object.entries({ ...quiet, ...more }).map(([key, value]) => [key, { value, updatedAt: number }])) });
const world: Record<string, Answer> = { 'POST https://push.example.com/one': { status: 201, text: '' }, 'POST https://push2.example.com/two': { status: 201, text: '' }, 'POST https://fcm.googleapis.com/fcm/send/three': { status: 201, text: '' },
  'POST https://api.openchamber.dev/v1/push/register-token': { json: { ok: true } }, 'POST https://api.openchamber.dev/v1/push/unregister-token': { json: { ok: true } },
  'POST https://api.openchamber.dev/v1/push/send': { json: { results: [{ token: 'aa01', ok: true }, { token: 'aa02', ok: true }] } }, 'POST https://api.openchamber.dev/v1/push/clear': { json: { results: [] } },
  'POST https://relay.example.com/*': { json: { results: [{ token: 'aa01', ok: true }] } },
  'POST https://api.push.apple.com/*': { status: 200, text: '' }, 'POST https://api.sandbox.push.apple.com/*': { status: 200, text: '' } };
const post = (target: string, body: Json, method = 'POST'): Step => ({ method, target, body });
const browser = (endpoint = 'https://push.example.com/one', more: Record<string, Json> = {}) => post('/api/push/subscribe', { endpoint, keys: subscriber, ...more });
const phone = (token = 'aa01', more: Record<string, Json> = {}) => post('/api/push/apns-token', { token, platform: 'ios', environment: 'production', ...more });
const leave: Step[] = [post('/api/push/subscribe', { endpoint: 'https://push.example.com/one' }, 'DELETE'), post('/api/push/apns-token', { token: 'aa01' }, 'DELETE')];
// Nobody is at the screen. The memory of the last scene would say otherwise.
const away = post('/api/push/visibility', { visible: false, clientId: 'window', platform: 'web' });
const skip = '^GET /api/session/(ses_\\w+|global)(\\?directory=\\S+)?$|^PATCH /api/session/ses_\\w+ .*"turn":\\{"endedAt"|^GET /api/session/ses_\\w+/message\\?limit=(1|3|8|20|50|100|200)&|^GET /api/credential|^GET /api/experimental/job|^(session-|unread|relay-identity|settings|preferences|remote-clients|project-identities)';

type Kit = { id: string; child: string; row: (id: string, more?: Record<string, Json>) => Record<string, unknown>; core: Record<string, unknown>; files: Record<string, Json>;
  turn: (end?: string, data?: Record<string, Json>, more?: { agent?: string; model?: string; message?: string; id?: string }) => Json[] };
const scene = (name: string, set: Record<string, Json>, steps: (kit: Kit) => Step[], more: Partial<Scene> = {}) => {
  number += 1;
  const id = `ses_${run}n${number}`, child = `${id}c`;
  const row = (one: string, rest: Record<string, Json> = {}) => ({ [`GET /api/session/${one}`]: { json: { data: { id: one, title: 'Tidy the shed', location, time: { created: 1, updated: 2, idle: 3 }, cost: 0, tokens: {}, ...rest } } } });
  const talk = (one: string) => ({ [`GET /api/session/${one}/message`]: { json: { data: [
    { id: 'msg_reply', type: 'assistant', finish: 'stop', agent: 'build', model: { id: 'claude-opus-4-6', providerID: 'p' }, content: [{ type: 'reasoning', text: 'hm' }, { type: 'text', text: '**Done**, the `shed` is tidy.\n\n```js\nx()\n```\n\n- one\n- two' }], time: { created: 20, completed: 30 } },
    { id: 'msg_ask', type: 'user', text: 'Tidy it', time: { created: 10 } }], cursor: {} } } });
  const kit: Kit = { id, child, row, files: {}, core: { ...row(id), ...row(child, { parentID: id, title: 'Helper' }), ...talk(id), ...talk(child), 'GET /api/session/active': { json: { data: {} } }, 'GET /api/experimental/job': { json: { data: [] } } },
    turn: (end = 'succeeded', data = {}, { agent = 'build', model = 'claude-opus-4-6', message = 'msg_reply', id: one = id } = {}) => [ev('session.execution.started', { sessionID: one }),
      ev('session.step.started', { sessionID: one, assistantMessageID: message, agent, model: { id: model, providerID: 'p' } }), ev('session.step.ended', { sessionID: one, assistantMessageID: message, finish: 'stop' }), ev(`session.execution.${end}`, { sessionID: one, ...data })] };
  const list = steps(kit);
  out.push({ name, listen: true, mine: id, skip, world, core: kit.core as Scene['core'], files: { 'data/settings.json': settings(set), 'data/preferences.json': preferences(set), 'data/relay-identity.json': identity as unknown as Json, ...kit.files },
    steps: [away, ...list, { target: '', events: [ev('session.deleted', { sessionID: id }), ev('session.deleted', { sessionID: child })], settle: 500 }], ...more });
};
const wait = (events: Json[], settle = 900): Step => ({ target: '', events, settle });
const both = [browser(), phone()];
const turns: [string, Record<string, Json>][] = [['as it comes', {}], ['off', { notifyOnCompletion: false, notifyOnError: false, notifyOnQuestion: false }], ['no pop-ups', { nativeNotificationsEnabled: false }], ['always', { notificationMode: 'always' }], ['no subtasks', { notifyOnSubtasks: false }],
  ['subagent errors', { notifyOnSubagentErrors: true }], ['in Ukrainian', { locale: 'uk' }], ['in Japanese', { locale: 'ja' }], ['short', { maxLastMessageLength: 9 }], ['odd length', { maxLastMessageLength: -1 }],
  ['own words', { notificationTemplates: { completion: { title: '{agent_name}/{model_name}/{session_name}', message: '{last_message} {project_name} {branch} {worktree} {session_id} {none}' }, error: { title: 'E {session_name}', message: '{last_message}' }, question: { title: 'Q {project_name}', message: '{last_message}!' }, subtask: { title: 'S', message: '{session_name}' } } }],
  ['empty words', { notificationTemplates: { completion: { title: ' ', message: '' }, error: { title: '{none}', message: '{none}' }, question: {} } }], ['half words', { notificationTemplates: { completion: { title: 'Only this' }, subtask: { title: 'Sub' } } }]];
const form = (sessionID: string, more: Record<string, Json> = {}, field: Record<string, Json> = { title: 'Which?', description: 'Which colour?' }) => ev('form.created', { form: { id: `frm_${event}`, sessionID, title: 'Colours', fields: [field], ...more } });
const permission = (sessionID: string, more: Record<string, Json> = {}) => ev('permission.asked', { id: `per_${event}`, sessionID, action: 'bash', resources: ['rm -rf build'], ...more });
for (const [name, set] of turns) {
  scene(`ready, ${name}`, set, (kit) => [...both, wait(kit.turn())]);
  scene(`ready of a subagent, ${name}`, set, (kit) => [...both, wait(kit.turn('succeeded', {}, { id: kit.child }))]);
  scene(`error, ${name}`, set, (kit) => [...both, wait(kit.turn('failed', { error: { type: 'ProviderError', message: 'It **broke**' } }))]);
  scene(`error of a subagent, ${name}`, set, (kit) => [...both, wait(kit.turn('failed', { error: { type: 'ProviderError', message: 'It broke' } }, { id: kit.child }))]);
  scene(`question, ${name}`, set, (kit) => [...both, wait([form(kit.id)], 1300)]);
  scene(`permission, ${name}`, set, (kit) => [...both, wait([permission(kit.id)], 1300)]);
}
for (const [name, more, field] of [['plan mode', { title: 'Plan  Mode' }], ['build agent', { title: 'build agent' }], ['no title', { title: '' }], ['no fields', { fields: [] }], ['no text', { title: '' }, {}], ['only a field title', {}, { title: 'Pick' }], ['long', {}, { description: 'x'.repeat(300) }]] as [string, Record<string, Json>, Record<string, Json>?][])
  scene(`question with ${name}`, {}, (kit) => [...both, wait([form(kit.id, more, field)], 1300)]);
scene('question of no session', {}, () => [...both, wait([form('global')], 1300)]);
scene('question of a workflow', {}, () => [...both, wait([form('global', { id: 'workflow:panel:run_1:q' })], 1300)]);
for (const [name, more] of Object.entries({ edit: { action: 'edit', resources: ['a.ts'] }, read: { action: 'read', resources: ['a.ts'] }, other: { action: 'webfetch', resources: ['https://x'] }, 'no resources': { resources: [] }, 'no action': { action: '', resources: [] }, message: { message: 'May I?' }, 'safety net': { message: 'Held by safety net · destructive' }, 'other note': { message: 'Held by safety net - x' } }) as [string, Record<string, Json>][])
  scene(`permission with ${name}`, {}, (kit) => [...both, wait([permission(kit.id, more)], 1300)]);
scene('a question answered at once', {}, (kit) => { const ask = form(kit.id) as { data: { form: { id: string } } }; return [...both, wait([ask as Json], 200), wait([ev('form.replied', { sessionID: kit.id, id: ask.data.form.id })], 900)]; });
scene('a question answered later', {}, (kit) => { const ask = form(kit.id) as { data: { form: { id: string } } }; return [...both, wait([ask as Json], 900), wait([ev('form.cancelled', { sessionID: kit.id, id: ask.data.form.id })], 900), ...leave]; });
scene('a permission given at once', {}, (kit) => { const ask = permission(kit.id) as { data: { id: string } }; return [...both, wait([ask as Json], 200), wait([ev('permission.replied', { sessionID: kit.id, requestID: ask.data.id, reply: 'once' })], 900)]; });
scene('a permission given later', {}, (kit) => { const ask = permission(kit.id) as { data: { id: string } }; return [...both, wait([ask as Json], 900), wait([ev('permission.replied', { sessionID: kit.id, requestID: ask.data.id, reply: 'once' })], 900), wait([ask as Json], 900)]; });
scene('two questions', {}, (kit) => [...both, wait([form(kit.id), form(kit.id, { title: 'Second' })], 1300)]);
scene('two permissions', {}, (kit) => [...both, wait([permission(kit.id), permission(kit.id, { action: 'edit', resources: ['b'] })], 1300)]);
scene('two turns close together', {}, (kit) => [...both, wait(kit.turn()), wait(kit.turn())]);
scene('an error and a good turn', {}, (kit) => [...both, wait(kit.turn('failed', { error: 'plain text' })), wait(kit.turn())]);
scene('stopped by the user', {}, (kit) => [...both, wait(kit.turn('interrupted', { reason: 'user' }))]);
scene('stopped by a shutdown', {}, (kit) => [...both, wait(kit.turn('interrupted', { reason: 'shutdown' }))]);
scene('an old idle event', {}, (kit) => [...both, wait([...kit.turn().slice(0, 3), ev('session.idle', { sessionID: kit.id })])]);
scene('seen before the next turn', {}, (kit) => [...both, wait(kit.turn()), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 1100 }]);
scene('a message sent after it', {}, (kit) => [...both, wait(kit.turn()), { method: 'POST', target: `/api/sessions/${kit.id}/message-sent`, settle: 1100 }]);
scene('the next turn clears it', {}, (kit) => [...both, wait(kit.turn()), wait([ev('session.execution.started', { sessionID: kit.id })], 600)]);
scene('seeing the chat clears its subagents', {}, (kit) => [...both, wait(kit.turn('succeeded', {}, { id: kit.child })), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 1100 }]);
scene('sending does not clear subagents', {}, (kit) => [...both, wait(kit.turn('succeeded', {}, { id: kit.child })), { method: 'POST', target: `/api/sessions/${kit.id}/message-sent`, settle: 700 }]);
const job = (kit: Kit, more: Record<string, Json>): Json => ({ id: 'job_1', kind: 'subagent', sessionID: kit.id, status: 'running', time: { started: Date.now() }, ...more });
for (const [name, more, active] of [['a subagent', {}, true], ['a subagent that is gone', {}, false], ['a command', { kind: 'shell', command: 'x' }, false], ['an image', { kind: 'image' }, false], ['an old image', { kind: 'image', time: { started: 5 } }, false]] as [string, Record<string, Json>, boolean][])
  scene(`waiting for ${name}`, {}, (kit) => { kit.core['GET /api/experimental/job'] = { json: { data: [job(kit, { childSessionID: kit.child, ...more })] } }; kit.core['GET /api/session/active'] = { json: { data: active ? { [`${kit.child}x`]: { type: 'running' }, [kit.child]: { type: 'running' } } : {} } }; return [...both, wait(kit.turn())]; });
scene('a working child without a job', {}, (kit) => { kit.core['GET /api/session/active'] = { json: { data: { [kit.child]: { type: 'running' } } } }; return [...both, wait(kit.turn())]; });
for (const [name, openchamber] of Object.entries({ 'a pool worker': { poolId: 'pool_1' }, 'a goal': { goal: { status: 'active', objective: 'x' } }, 'a side chat': { kind: 'btw', originalSessionID: 'ses_x' }, 'a workflow agent': { kind: 'workflow-agent', parentID: 'run_1', parentKind: 'run' }, 'an operator child': { kind: 'operator-child', parentID: 'ses_x' } }) as [string, Json][])
  scene(`ready of ${name}`, {}, (kit) => { Object.assign(kit.core, kit.row(kit.id, { metadata: { openchamber } })); return [...both, wait(kit.turn()), wait([form(kit.id)], 1300)]; });
scene('OpenCode does not know the session', {}, (kit) => { kit.core[`GET /api/session/${kit.id}`] = { status: 404, json: {} }; delete kit.core[`GET /api/session/${kit.id}/message`]; return [...both, wait(kit.turn()), wait([form(kit.id), permission(kit.id)], 1300)]; });
scene('no title and odd names', {}, (kit) => { Object.assign(kit.core, kit.row(kit.id, { title: '' })); return [...both, wait(kit.turn('succeeded', {}, { agent: 'my-plan_agent x', model: 'gpt-5-2-codex_mini' }))]; });
scene('a long reply', {}, (kit) => { kit.core[`GET /api/session/${kit.id}/message`] = { json: { data: [{ id: 'msg_reply', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: `${'я'.repeat(245)}😀😀😀😀 end` }], time: { created: 1, completed: 2 } }] } }; return [...both, wait(kit.turn())]; });
scene('nobody subscribed', {}, (kit) => [...leave, wait(kit.turn()), wait([form(kit.id)], 1300)]);
// Who is at a screen, and which.
for (const [name, body] of Object.entries({ 'a window': { platform: 'web' }, 'a phone': { platform: 'ios' }, 'the app': { platform: 'desktop' }, 'an unknown one': {} }) as [string, Record<string, Json>][]) for (const mode of ['hidden-only', 'always'])
  scene(`${name} is open, ${mode}`, { notificationMode: mode }, (kit) => [...both, browser('https://push2.example.com/two', { platform: 'android' }), post('/api/push/visibility', { visible: true, clientId: 'window', ...body }), wait(kit.turn()), post('/api/push/subscribe', { endpoint: 'https://push2.example.com/two' }, 'DELETE')]);
for (const on of [true, false]) scene(`work at the computer, ${on ? 'phones stay quiet' : 'phones ring'}`, { suppressMobilePushWhileDesktopActive: on }, (kit) => [...both, post('/api/push/visibility', { visible: false, clientId: 'window', platform: 'desktop', desktopActive: true }), wait(kit.turn())]);
// What the push services say.
for (const [name, answer] of [['404', { status: 404, text: '' }], ['410', { status: 410, text: '' }], ['400', { status: 400, text: 'no' }], ['429', { status: 429, text: '' }], ['500', { status: 500, text: '' }], ['a redirect', { status: 302, headers: { location: 'https://push2.example.com/two' }, text: '' }]] as [string, Answer][]) {
  scene(`the browser service says ${name}`, {}, (kit) => [...both, { ...wait(kit.turn()), world: { ...world, 'POST https://push.example.com/one': answer } }, { target: '/api/push/visibility' }]);
  scene(`the relay says ${name}`, {}, (kit) => [...both, { ...wait(kit.turn()), world: { ...world, 'POST https://api.openchamber.dev/v1/push/send': answer } }]);
  scene(`the relay refuses a registration with ${name}`, {}, () => [{ ...phone(), world: { ...world, 'POST https://api.openchamber.dev/v1/push/register-token': answer, 'POST https://api.openchamber.dev/v1/push/unregister-token': answer } }, leave[1] as Step]);
}
for (const [name, results] of Object.entries({ 'a dead token': [{ token: 'aa01', ok: false, drop: true }], nothing: [], 'another token': [{ token: 'zz', ok: true }], 'no list': null }) as [string, Json][])
  scene(`the relay answers about ${name}`, {}, (kit) => [...both, phone('aa02'), { ...wait(kit.turn()), world: { ...world, 'POST https://api.openchamber.dev/v1/push/send': { json: { results } } } }, post('/api/push/apns-token', { token: 'aa02' }, 'DELETE')]);
scene('several phones', {}, (kit) => [phone('aa01', { environment: 'sandbox' }), phone('aa02', { platform: 'android' }), phone('aa03', { pushKey }), phone('aa04', { pushKey, environment: 'sandbox' }), wait(kit.turn()), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 1100 }, ...['aa02', 'aa03', 'aa04'].map((token) => post('/api/push/apns-token', { token }, 'DELETE'))]);
// A service that says nothing holds up no other notice.
scene('the relay is silent', {}, (kit) => [...both, { ...wait(kit.turn()), world: { ...world, 'POST https://api.openchamber.dev/v1/push/send': { json: { results: [] }, wait: 6000 } } }, wait([form(kit.id)], 1300), { target: '', world, settle: 4500 }]);
scene('a sealed question', {}, (kit) => [phone('aa03', { pushKey }), wait([form(kit.id)], 1300), wait([permission(kit.id)], 1300), post('/api/push/apns-token', { token: 'aa03' }, 'DELETE')]);
// Work that looks done and an agent that waits. The classifier the user chose says which.
const judge = { 'data/classification.json': { version: 1, source: 'custom' }, 'data/classifier-endpoint.json': { version: 1, endpoint: { url: 'https://gateway.example.com/jev', model: 'jev-x', key: 'invented' } } } as Record<string, Json>;
const say = (report: number, agent_continues: number, waits_reader: number, offers_agent: number, recap = 0): Record<string, Answer> => ({ ...world, 'POST https://gateway.example.com/jev': { json: { answers: Object.fromEntries(Object.entries({ report, agent_continues, waits_reader, offers_agent, recap }).map(([key, noul]) => [key, { noul }])) } } });
const told: [string, Record<string, Answer>][] = [['waits', say(0.1, 0.1, 0.9, 0.1)], ['done', say(0.9, 0.1, 0.1, 0.1)], ['done and offers more', say(0.9, 0.1, 0.1, 0.8)], ['neither', say(0.1, 0.9, 0.1, 0.1)], ['nothing', { ...world, 'POST https://gateway.example.com/jev': { status: 500, text: '' } }]];
for (const [name, answers] of told) for (const [which, set] of Object.entries({ both: { notifyOnWorkDone: true, notifyOnWaitingOnYou: true }, 'only waiting': { notifyOnWaitingOnYou: true, notifyOnCompletion: false }, 'only done': { notifyOnWorkDone: true, notifyOnCompletion: false }, 'own words': { notifyOnWaitingOnYou: true, locale: 'de', notificationTemplates: { waitingOnYou: { title: 'W {session_name}', message: 'm {last_message}' } } } }) as [string, Record<string, Json>][])
  scene(`the answer: ${name}, told ${which}`, set, (kit) => { Object.assign(kit.files, judge); return [...both, { ...wait(kit.turn(), 2500), world: answers }]; });
scene('waiting, but the chat was read', { notifyOnWaitingOnYou: true }, (kit) => { Object.assign(kit.files, judge); return [...both, { ...wait(kit.turn(), 300), world: { ...world, 'POST https://gateway.example.com/jev': { ...(say(0, 0, 0.9, 0)['POST https://gateway.example.com/jev'] as Answer), wait: 1000 } } }, { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 2500 }]; });
if (process.env.LONG) scene('work looks done for ten minutes', { notifyOnWorkDone: true }, (kit) => { Object.assign(kit.files, judge); return [...both, { ...wait(kit.turn(), 604_000), world: say(0.9, 0.1, 0.1, 0.1) }]; });

// Phones of the server's OpenChamber account. Needs a stand with --env=OPENCHAMBER_ACCOUNT_API_URL=https://api.openchamber.dev
if (process.env.ACCOUNT) {
  const api = 'https://api.openchamber.dev';
  const signed = (more: Record<string, Json> = {}): Record<string, Json> => ({ 'data/openchamber-account.json': { version: 1, pendingRevocations: [], accounts: [{ apiUrl: api, accountId: 'acc_parity01', deviceId: 'dev_parity_000001', siteUrl: 'https://openchamber.dev', token: 'oc_app_invented', profile: { id: 'acc_parity01', email: 'lab@example.com', name: 'Lab', avatarUrl: null }, avatar: null, installId: null, signedInAt: Date.now(), checkedAt: Date.now(),
    machine: { instanceId: 'inst_parity', relayServerId: null, relayClaim: 'none', lastHeartbeatAt: Date.now(), accessEpoch: 1, liveDeviceIds: ['dev_parity_000001'], pushDevicesVersion: `v${number}`, ...more } }] } });
  const list = (ids: string[], more: Record<string, Json> = {}): Answer => ({ json: { version: `v${number}`, devices: ids.map((deviceId) => ({ deviceId, platform: 'ios', sealPublicJwk: accountPhone, ...more })) } });
  const sent = (...ids: string[]): Answer => ({ json: { results: ids.map((deviceId) => ({ deviceId, ok: true, status: 200 })), skipped: [] } });
  const service = (phones: Answer, result: Answer): Record<string, Answer> => ({ ...world, [`GET ${api}/v1/push/devices`]: phones, [`POST ${api}/v1/push/account/send`]: result, [`POST ${api}/v1/push/account/clear`]: result,
    [`POST ${api}/v1/instances/heartbeat`]: { json: { instance: { id: 'inst_parity' }, nextHeartbeatSec: 3600, owner: { accountId: 'acc_parity01', accessEpoch: 1 }, liveDeviceIds: ['dev_parity_000001'], pushDevicesVersion: `v${number}` } } });
  const play = (name: string, phones: () => Answer, result: Answer, steps: (kit: Kit) => Step[], machine: Record<string, Json> = {}, set: Record<string, Json> = {}) => scene(`account: ${name}`, set, (kit) => { Object.assign(kit.files, signed(machine)); return [...both, ...steps(kit)]; }, { world: service(phones(), result),
    // Staying signed in belongs to the account, not to its phones.
    skip: `${skip}|^openchamber-account|^\\w+ https://api.openchamber.dev/v1/(keys|account|instances)\\b` });
  const view = (kit: Kit): Step => ({ method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 900 });
  const known = (id: string): Step => phone('aa01', { accountDeviceIds: [id] });
  play('two phones', () => list(['phone-1', 'phone-2']), sent('phone-1', 'phone-2'), (kit) => [wait(kit.turn(), 1300), view(kit)]);
  play('a phone that also has a token', () => list(['phone-1']), sent('phone-1'), (kit) => [known('phone-1'), wait(kit.turn(), 1300), view(kit)]);
  play('a phone the service could not reach', () => list(['phone-1']), { json: { results: [{ deviceId: 'phone-1', ok: false, status: 410, reason: 'gone' }] } }, (kit) => [known('phone-1'), wait(kit.turn(), 1300)]);
  play('a question', () => list(['phone-1']), sent('phone-1'), (kit) => [wait([form(kit.id)], 1500), view(kit)]);
  play('a plugin notice of no session', () => list(['phone-1']), sent('phone-1'), () => [{ method: 'POST', target: '/api/notifications/emit', body: { title: 'Hello', tag: 'long tag '.repeat(6) }, settle: 1000 }]);
  play('no phones', () => list([]), sent(), (kit) => [wait(kit.turn(), 1300)]);
  play('many phones', () => list(Array.from({ length: 53 }, (_, i) => `phone-${i}`)), sent(), (kit) => [wait(kit.turn(), 1600), view(kit)]);
  play('a broken key', () => list(['phone-1'], { sealPublicJwk: { ...accountPhone, x: 'AAAA' } }), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)]);
  play('a key of another kind', () => list(['phone-1'], { sealPublicJwk: { kty: 'RSA' } }), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)]);
  play('an unknown platform', () => list(['phone-1'], { platform: 'watch' }), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)]);
  for (const status of [401, 404, 429, 500]) play(`the list says ${status}`, () => ({ status, json: { error: 'no' } }), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)]);
  for (const status of [401, 500]) play(`sending says ${status}`, () => list(['phone-1']), { status, json: { error: 'no' } }, (kit) => [known('phone-1'), wait(kit.turn(), 1300), view(kit)]);
  play('a long reply', () => list(['phone-1']), sent('phone-1'), (kit) => { kit.core[`GET /api/session/${kit.id}/message`] = { json: { data: [{ id: 'msg_reply', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: 'я'.repeat(1800) }], time: { created: 1, completed: 2 } }] } }; return [wait(kit.turn(), 1300)]; }, {}, { maxLastMessageLength: 2000 });
  play('the lease ended', () => list(['phone-1']), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)], { lastHeartbeatAt: 1 });
  play('not registered yet', () => list(['phone-1']), sent('phone-1'), (kit) => [wait(kit.turn(), 1300)], { instanceId: null });
  play('the computer is in use', () => list(['phone-1']), sent('phone-1'), (kit) => [post('/api/push/visibility', { visible: true, clientId: 'window', platform: 'web' }), wait(kit.turn(), 1300)]);
}

// A goal that ends by itself. The tick comes three seconds after the turn.
// What goals and reviews ask OpenCode is theirs. Here only the notice counts.
const theirs = `${skip}|^(GET|PATCH) /api/|^POST /api/session/`;
const shed = { id: 'goal_1', objective: 'Tidy the shed', status: 'active', createdAt: 1, updatedAt: 1 } as Record<string, Json>;
const progress = (all_done: number, remaining: number, needs_user: number): Record<string, Answer> => ({ ...world, 'POST https://gateway.example.com/jev': { json: { answers: Object.fromEntries(Object.entries({ all_done, remaining, needs_user }).map(([key, noul]) => [key, { noul }])) } } });
const goal = (name: string, more: Record<string, Json>, set: Record<string, Json> = {}, reply: Record<string, Json> = {}, answers = world, row: Record<string, Json> = {}, open?: Step) => scene(`goal, ${name}`, { sessionGoalEnabled: true, sessionGoalChecker: 'classifier', ...set }, (kit) => {
  Object.assign(kit.files, judge);
  Object.assign(kit.core, kit.row(kit.id, { metadata: { openchamber: { goal: { ...shed, ...more } } }, ...row }), { [`PATCH /api/session/${kit.id}`]: { status: 204 } });
  kit.core[`GET /api/session/${kit.id}/message`] = { json: { data: [{ id: 'msg_reply', type: 'assistant', finish: 'stop', agent: 'build', model: { id: 'claude-opus-4-6', providerID: 'p' }, content: [{ type: 'text', text: 'The shed is tidy.' }], tokens: { input: 900, output: 200, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 20, completed: 30 }, ...reply },
    { id: 'msg_ask', type: 'user', text: 'Tidy it', time: { created: 10 } }], cursor: {} } };
  return [...both, ...(open ? [open] : []), { ...wait(kit.turn(), 5500), world: answers }, { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 700 }];
}, { skip: theirs });
const failed = { finish: 'error', error: { type: 'ProviderError', message: 'It broke' } };
goal('over its budget', { tokenBudget: 1000 });
goal('over its budget, in Ukrainian', { tokenBudget: 1000 }, { locale: 'uk' });
goal('over its budget, completion off', { tokenBudget: 1000 }, { notifyOnCompletion: false });
goal('over its budget, no pop-ups', { tokenBudget: 1000 }, { nativeNotificationsEnabled: false });
goal('over its budget, always', { tokenBudget: 1000 }, { notificationMode: 'always' });
goal('a failed turn', {}, {}, failed);
goal('too many turns', { turnsUsed: 500 });
goal('a long objective', { tokenBudget: 1000, objective: 'Tidy the shed. '.repeat(30).trim() });
goal('done', {}, {}, {}, progress(0.95, 0.05, 0.05));
goal('needs the reader', {}, {}, {}, progress(0.05, 0.9, 0.95));
goal('goes on', {}, {}, {}, progress(0.05, 0.95, 0.05));
goal('of a pool worker', { tokenBudget: 1000 }, {}, {}, world, { metadata: { openchamber: { poolId: 'pool_1', goal: { ...shed, tokenBudget: 1000 } } } });
// A review between two chats. Each ending is its own notice.
const prompts = { reviewStart: 'Review it', reviewRules: 'Rules', feedbackToImplementer: 'Fix {{review_feedback}}', responseToReviewer: 'Answer {{implementation_response}}' };
const review = (name: string, outcome: string, text: string, set: Record<string, Json> = {}, error?: Json, settle = 2500) => scene(`review, ${name}`, set, (kit) => {
  const other = `${kit.id}r`;
  Object.assign(kit.core, kit.row(other, { title: 'Reviewer' }), { [`GET /api/session/${other}/message`]: { json: { data: [], cursor: {} } } });
  const idle = { id: 'msg_idle2', type: 'idle', outcome, time: { created: 40 } };
  for (const [verb, route] of [['POST', 'prompt'], ['POST', 'synthetic']]) kit.core[`${verb} /api/session/${other}/${route}`] = kit.core[`${verb} /api/session/${kit.id}/${route}`] = { json: { data: { id: 'msg_sent' } } };
  const core = { ...kit.core, [`GET /api/session/${other}/message`]: { json: { data: [idle, { id: 'msg_verdict', type: 'assistant', finish: 'stop', agent: 'build', model: { id: 'claude-opus-4-6', providerID: 'p' }, content: text ? [{ type: 'text', text }] : [], time: { created: 30, completed: 35 }, ...(error ? { error } : {}) }], cursor: {} } } } as Scene['core'];
  return [...both, { ...post('/api/auto-review/runs', { originalSessionID: kit.id, reviewSessionID: other, directory: '/p/project', prompts }), settle: 9000 },
    { ...wait(kit.turn('succeeded', {}, { id: other }), settle), ...(core ? { core } : {}) }, { method: 'DELETE', target: `/api/auto-review/runs/${kit.id}` }];
}, { ...(process.env.LOUD ? { skip: '^$' } : { skip: theirs }), ...(settle > 2500 ? { listen: false } : {}) });
const clean = 'FINAL_REVIEW_STATUS: no_remaining_findings', disputed = 'FINAL_REVIEW_STATUS: disputed';
review('clean', 'succeeded', clean);
review('clean, in Ukrainian', 'succeeded', clean, { locale: 'uk' });
review('clean, no pop-ups', 'succeeded', clean, { nativeNotificationsEnabled: false });
review('clean, completion off', 'succeeded', clean, { notifyOnCompletion: false });
review('clean with remarks', 'succeeded', `Rename the shed.\n${clean}`, {}, undefined, 8000);
review('disputed', 'succeeded', `Disputed findings:\nThe shed is fine\n${disputed}`);
review('findings', 'succeeded', 'The door is open.');
review('a failed turn', 'failed', '', {}, { type: 'ProviderError', message: 'It **broke** '.repeat(30) });
review('no words', 'succeeded', '');
review('stopped', 'interrupted', '');
// What plugins send.
const emit = (body: Json, settle = 400, more: Partial<Step> = {}): Step => ({ method: 'POST', target: '/api/notifications/emit', body, settle, ...more });
scene('a plugin notice', {}, (kit) => [...both, emit({ title: 'Deployed', body: 'All **good**', tag: 'deploy', sessionId: kit.id, directory: '/p/project' }), emit({ title: 'Deployed', body: 'Again', tag: 'deploy', sessionId: kit.id }), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 600 }]);
scene('a plugin notice of no session', {}, () => [...both, emit({ title: 'Hello' }), emit({ body: 'Only text', tag: 'one' }), emit({ title: 'T', tag: 'one', sessionId: 'ses_unknown' })]);
scene('a plugin notice survives a new turn', {}, (kit) => [...both, emit({ title: 'Stay', tag: 'stay', sessionId: kit.id }), wait([ev('session.execution.started', { sessionID: kit.id })], 600), ...leave]);
for (const [name, set] of Object.entries({ 'pop-ups off': { nativeNotificationsEnabled: false }, always: { notificationMode: 'always' } }) as [string, Record<string, Json>][]) scene(`a plugin notice, ${name}`, set, (kit) => [...both, emit({ title: 'A', body: 'b', sessionId: kit.id, showWhenFocused: false }), emit({ title: 'A', showWhenFocused: true })]);
scene('odd plugin notices', {}, () => [...[{}, [], { title: '' }, { title: '  ' }, { title: 'x'.repeat(121) }, { body: 'x'.repeat(501) }, { title: 5 }, { title: null }, { tag: 'x' }, { title: 'a', tag: 'x'.repeat(129) }, { title: 'a', sessionId: '' }, { title: 'a', directory: 7 }, { title: 'a', showWhenFocused: 'yes' }, { title: 'a', other: 1 }].map((body) => emit(body as Json, 0)), emit(null, 0), { method: 'POST', target: '/api/notifications/emit', raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'POST', target: '/api/notifications/emit' }], { listen: false });
scene('too many plugin notices', {}, () => [{ target: '', settle: 10_200 }, ...Array.from({ length: 12 }, (_, i) => emit({ title: `n${i}` }, 0))]);

// Every address by everyone who may call it, with bodies good and odd.
const calls: [string, string, Json[]][] = [['GET', '/api/push/vapid-public-key', []], ['GET', '/api/push/delivery', []], ['GET', '/api/push/visibility', []], ['GET', '/api/notifications/channels', []], ['GET', '/api/session-activity', []], ['GET', '/api/sessions/snapshot', []], ['GET', '/api/sessions/status', []], ['GET', '/api/sessions/status?machines=', []], ['GET', '/api/sessions/status?origin=own', []], ['GET', '/api/sessions/ses_x/status', []],
  ['POST', '/api/push/subscribe', [{}, [], { endpoint: 'https://push.example.com/one' }, { endpoint: ' https://push.example.com/one ', keys: { p256dh: ` ${subscriber.p256dh} `, auth: subscriber.auth } }, { endpoint: 5, keys: subscriber }, { endpoint: 'https://push.example.com/one', keys: {} }, { endpoint: 'not an address', keys: { p256dh: 'x', auth: 'y' } }, { endpoint: 'https://push.example.com/one', keys: subscriber, platform: 7, origin: 'ftp://x' }]],
  ['DELETE', '/api/push/subscribe', [{}, { endpoint: '' }, { endpoint: 'https://unknown.example.com' }, { endpoint: 'not an address' }, { endpoint: 'https://push.example.com/one' }]],
  ['POST', '/api/push/apns-token', [{}, { token: '' }, { token: 7 }, { token: ' zz not hex ' }, { token: 'aa09' }, { token: 'aa09', platform: 'windows', environment: 'x' }, { token: 'aa09', platform: 'android', environment: 'sandbox' }, { token: 'aa09', pushKey: 'short' }, { token: 'aa09', pushKey, accountDeviceIds: ['d1', 'd1', 'd2'] }, { token: 'aa09', accountDeviceIds: ['bad id'] }, { token: 'aa09', accountDeviceIds: 'x' }]],
  ['DELETE', '/api/push/apns-token', [{}, { token: 'never seen' }, { token: 'aa09', platform: 'android' }, { token: 'aa09' }]],
  ['POST', '/api/push/visibility', [{}, { visible: true }, { visible: 'yes', clientId: 'w' }, { visible: false, clientId: 'w', platform: 'x'.repeat(50) }, { visible: false }, { visible: true, clientId: '', platform: 'ios' }, { visible: false }]],
  ['POST', '/api/sessions/ses_x/view', [{}, 5]], ['POST', '/api/sessions/ses_x/message-sent', [{}]], ['POST', '/api/notifications/auto-accept', [{}, { enabled: true }]],
  ['PUT', '/api/notifications/channels/telegram/account', [{}, { token: 'x' }, { instance: 'a', token: 'b', username: 'c' }]], ['DELETE', '/api/notifications/channels/telegram/account', [{}]], ['POST', '/api/notifications/emit', [{ title: 'by role' }]]];
for (const auth of ['owner', 'device', 'hub', 'none'] as const) {
  let first = true;
  for (const [method, target, bodies] of calls) {
    scene(`${method} ${target} by ${auth}`, {}, () => [...(first ? [] : []), { method, target, auth }, ...bodies.map((body) => ({ method, target, auth, body })), ...(method === 'GET' ? [] : [{ method, target, auth, raw: '{"a":', headers: { 'content-type': 'application/json' } }, { method, target, auth, raw: '', headers: { 'content-type': 'application/json' } }, { method, target, auth, raw: 'x', headers: { 'content-type': 'text/plain' } }, { method, target, auth, raw: JSON.stringify({ token: 'x'.repeat(20_000) }), headers: { 'content-type': 'application/json' } }])].map((step) => ({ ...step, settle: 60 })), { listen: false });
    first = false;
  }
  if (auth === 'none') continue;
  scene(`notices reach what ${auth} registered`, {}, (kit) => [{ ...browser(), auth }, { ...phone(), auth }, wait(kit.turn()), ...leave.map((step) => ({ ...step, auth }))]);
}
// What another machine is told of this one: also the questions of other folders and of workflows.
const second = { id: `path_${Buffer.from('/p/other').toString('base64url')}`, path: '/p/other', label: 'Shed', addedAt: 1700000000001 };
scene('own status for another machine', { projects: [project, second] }, (kit) => {
  kit.files['other/shed.txt'] = 'A folder of a second project';
  Object.assign(kit.core, kit.row(kit.child, { title: 'Elsewhere', location: { directory: '/p/other' } }));
  const own = (auth: NonNullable<Step['auth']>): Step => ({ target: '/api/sessions/status?origin=own', auth });
  const ask = [form(kit.id), { ...(form(kit.child) as Record<string, Json>), location: { directory: '/p/other' } }, form('global', { id: `workflow:panel:${run}:q` })];
  return [...both, ...ask.map((one) => wait([one], 1200)), own('hub'), own('device'), own('owner'), wait(ask.map((one) => { const { id, sessionID } = (one as { data: { form: { id: string; sessionID: string } } }).data.form; return ev('form.replied', { id, sessionID }); }), 900), own('hub')];
});
// push.example.com leads to this machine too, so these only add addresses that say so themselves.
scene('browsers of private addresses', {}, (kit) => {
  const places = ['https://127.0.0.1/a', 'https://localhost/a', 'https://[::1]/a', 'http://push.example.com/one'];
  return [...places.map((place) => browser(place)), browser(), wait(kit.turn(), 2000), ...places.map((endpoint) => post('/api/push/subscribe', { endpoint }, 'DELETE')), ...leave];
});
scene('a second project', { projects: [project, second] }, (kit) => {
  const there = (events: Json[]) => events.map((one) => ({ ...(one as Record<string, Json>), location: { directory: '/p/other' } }));
  kit.files['other/shed.txt'] = 'A folder of a second project';
  for (const id of [kit.id, kit.child]) Object.assign(kit.core, kit.row(id, { title: 'Elsewhere', location: { directory: '/p/other' } }));
  return [...both, wait(there(kit.turn()), 3500), wait(there([form(kit.id)]), 1500), wait(there([permission(kit.id)]), 2500), wait(there(kit.turn('failed', { error: { type: 'ProviderError', message: 'It broke' } }, { id: kit.child, message: 'msg_2' })), 3500), ...leave];
});
// OpenCode names no folder when a turn ends, so the chat has to be asked.
scene('a second project, events without a folder', { projects: [project, second] }, (kit) => {
  const bare = (events: Json[]) => events.map((one) => { const { location: _, ...rest } = one as Record<string, Json>; return rest; });
  kit.files['other/shed.txt'] = 'A folder of a second project';
  for (const id of [kit.id, kit.child]) Object.assign(kit.core, kit.row(id, { title: 'Elsewhere', location: { directory: '/p/other' } }));
  return [...both, wait(bare(kit.turn()), 3500), wait(bare(kit.turn('failed', { error: { type: 'ProviderError', message: 'It broke' } }, { id: kit.child, message: 'msg_2' })), 3500), ...leave];
});
// A phone that is open hears of a goal too, a window on the computer silences the browsers.
goal('over its budget, a phone is open', { tokenBudget: 1000 }, {}, {}, world, {}, post('/api/push/visibility', { visible: true, clientId: 'phone', platform: 'ios' }));
goal('over its budget, a window is open', { tokenBudget: 1000 }, {}, {}, world, {}, post('/api/push/visibility', { visible: true, clientId: 'window', platform: 'web' }));
scene('ten devices of one session', {}, (kit) => [...Array.from({ length: 12 }, (_, i) => phone(`bb${i}`)), phone('bb5'), wait(kit.turn()), ...Array.from({ length: 12 }, (_, i) => post('/api/push/apns-token', { token: `bb${i}` }, 'DELETE'))]);
scene('the same phone for the owner and the device', {}, (kit) => [{ ...browser(), auth: 'owner' }, { ...browser(), auth: 'device' }, { ...phone(), auth: 'owner' }, { ...phone(), auth: 'device' }, wait(kit.turn()), { ...(leave[0] as Step), auth: 'device' }, { ...(leave[1] as Step), auth: 'device' }, ...leave]);
scene('files of a stranger', {}, (kit) => { Object.assign(kit.files, { 'data/push-subscriptions.json': '{broken', 'data/apns-tokens.json': { version: 2, tokensBySession: {} } }); return [...both, wait(kit.turn()), ...leave]; });
scene('unhashed keys of an older version', {}, (kit) => { Object.assign(kit.files, { 'data/push-subscriptions.json': { version: 1, subscriptionsBySession: { 'plain-token': [{ endpoint: 'https://push.example.com/one', ...subscriber, createdAt: 5 }], broken: 5 } }, 'data/apns-tokens.json': { version: 1, tokensBySession: { 'plain-token': [{ deviceToken: 'aa01' }, { deviceToken: '' }, 7], '': [{ deviceToken: 'aa02', platform: 'android', environment: 'sandbox' }] } } }); return [phone('aa09'), browser('https://push2.example.com/two'), wait(kit.turn()), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 500 }]; });
// Straight to Apple, for a stand with --env=OPENCHAMBER_PUSH_RELAY_DISABLED=true.
if (process.env.DIRECT) {
  out.length = 0;
  const key = { keyId: 'KEY1234567', teamId: 'TEAM123456', p8: appleKey };
  const saved: [string, Json][] = [['the whole key', { ...key, bundleId: 'my.app', environment: 'sandbox' }], ['no bundle', key], ['production', { ...key, environment: 'PRODUCTION' }], ['a key in one line', { ...key, p8: appleKey.replaceAll('\n', '\\n') }], ['spaces', { keyId: ' KEY1234567 ', teamId: ' TEAM123456', p8: ` ${appleKey} `, bundleId: ' ' }], ['no key', { keyId: 'KEY1234567', teamId: 'TEAM123456' }], ['no team', { ...key, teamId: '' }], ['a number', { ...key, keyId: 5 }], ['a list', []], ['nothing', null]];
  const bye = (...tokens: string[]) => tokens.map((token) => post('/api/push/apns-token', { token }, 'DELETE'));
  for (const [name, apnsConfig] of saved) scene(`direct, ${name}`, { apnsConfig }, (kit) => [...both, phone('aa02', { environment: 'sandbox' }), wait(kit.turn()), { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 700 }, leave[0] as Step, ...bye('aa01', 'aa02')]);
  for (const [name, answer] of Object.entries({ 'gone 410': { status: 410, json: { reason: 'Unregistered' } }, 'bad token': { status: 400, json: { reason: 'BadDeviceToken' } }, 'another topic': { status: 400, json: { reason: 'DeviceTokenNotForTopic' } }, 'too many': { status: 429, json: { reason: 'TooManyRequests' } }, 'no reason': { status: 500, text: 'oops' }, 'cut line': { drop: true } }) as [string, Answer][])
    scene(`direct, ${name}`, { apnsConfig: key }, (kit) => [...both, { ...wait(kit.turn(), 1200), world: { ...world, 'POST https://api.push.apple.com/*': answer } }, { method: 'POST', target: `/api/sessions/${kit.id}/view`, settle: 700 }]);
  scene('direct, sealed and Android', { apnsConfig: key }, (kit) => [phone('aa03', { pushKey }), phone('aa04', { platform: 'android' }), wait(kit.turn()), wait([form(kit.id)], 1300), ...bye('aa03', 'aa04')]);
  scene('direct, a question and a permission', { apnsConfig: key }, (kit) => [phone(), wait([form(kit.id)], 1300), wait([permission(kit.id)], 1300), ...bye('aa01')]);
}
// Answers to pages shared by link, for a stand with --seed=scenes/notices.ts: the servers read these files
// only when they start, and ask the relay once a minute. The pages went through three relays, each with an answer of its own.
const linkKey = Buffer.from([...Array(32).keys()]).toString('base64url'), pin = '482915';
const sealAnswer = (answer: Json) => {
  const iv = Buffer.alloc(12, 7);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hkdfSync('sha256', Buffer.from(linkKey, 'base64url'), Buffer.from(pin), Buffer.from('openchamber-share-v1 enc'), 32)), iv);
  cipher.setAAD(Buffer.from('openchamber-share-v1 answer'));
  return Buffer.concat([Buffer.from([1]), iv, cipher.update(JSON.stringify(answer), 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
};
const sharedPages: [string, string, string, string, string][] = [['ses_sharedone', 'call_1', 'Pick a colour', 'Olena', 'https://relay.example.com'], ['ses_sharedtwo', 'call_1', 'Pick a door', 'Olena', 'https://push2.example.com'], ['ses_sharedtwo', 'call_2', 'Pick a roof', 'Taras', 'https://gateway.example.com']];
const shareOf = (n: number) => `AbCdEfGhIjKlMnOpQrSt0${n}`;
export const seed = (dir: string) => {
  const folder = path.join(dir, 'data/share-pages');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  sharedPages.forEach(([sessionId, callId, title, label, relayBase], n) => {
    const id = `sp_${createHash('sha256').update(`${sessionId}\0${callId}`).digest('hex').slice(0, 32)}`;
    writeFileSync(path.join(folder, `${id}.html`), '<p>Pick</p>', { mode: 0o600 });
    writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ version: 1, id, sessionId, callId, title, kind: 'questionnaire', expectAnswer: true, summary: null, createdAt: Date.now() - 60_000, archivedAt: null,
      expiresAt: Date.now() + 3_600_000, relayBase, documentState: 'ready', recipients: [{ recipientId: 'r1', label, pin, linkKey, shareId: shareOf(n), url: `${relayBase}/p/${shareOf(n)}`, status: 'open',
        opens: [], answeredAt: null, answer: null, delivery: null, relayClosed: false, error: null, via: 'link', email: null, account: null }] }), { mode: 0o600 });
  });
};
if (process.env.SHARES) {
  out.length = 0;
  const answered = (name: string, pages: number[], set: Record<string, Json> = {}) => scene(name, { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.com/ws' }, ...set }, (kit) => {
    const id = sharedPages[pages[0] ?? 0]?.[0] ?? '';
    Object.assign(kit.core, kit.row(id), { [`POST /api/session/${id}/synthetic`]: { json: { data: { id: 'msg_sent' } } } });
    return [...both, { target: '', settle: 85_000 }, { method: 'POST', target: `/api/sessions/${id}/view`, settle: 900 }];
  }, { skip: `${theirs}|example.com/p/`, world: { ...world, ...Object.fromEntries(pages.flatMap((n) => { const base = sharedPages[n]?.[4] ?? ''; return [
    [`POST ${base}/p/states`, { json: { states: [{ id: shareOf(n), status: 'answered', opens: [1700000000000], answeredAt: 1700000000001, answer: sealAnswer({ v: 1, summary: ' Blue, **please** ', data: { colour: 'blue' }, submittedAt: 1700000000000 }) }] } }],
    [`POST ${base}/p/${shareOf(n)}/close`, { json: { id: shareOf(n), status: 'answered', closed: true } }]]; })) } });
  answered('shared pages, one answer', [0]);
  answered('shared pages, two answers', [1, 2], { locale: 'uk' });
}
// The address of the first browser stays in memory, so these come last.
scene('the first browser names the public address', {}, () => [{ method: 'POST', target: '/api/push/subscribe', body: { endpoint: 'https://push.example.com/one', keys: subscriber, platform: 'ios', origin: 'https://my.example.com' } }], { listen: false });
scene('a device loses its access', {}, (kit) => [{ ...browser(), auth: 'device' }, { ...phone(), auth: 'device' }, browser('https://push2.example.com/two'), wait(kit.turn()), { method: 'DELETE', target: '/api/client-auth/clients/<device>', blind: true, settle: 1500 }, wait(kit.turn()), { ...phone(), auth: 'device' }]);
// The daily check takes what people meet most. Each scene waits for the server about a second.
const often = /^(ready, (as it comes|own words|in Ukrainian)|ready of a subagent, as it|error, as it|question, as it|permission, as it|question with plan mode|a question answered|a permission given|seen before|a message sent after|the next turn|seeing the chat|waiting for a subagent$|a phone is open, hidden|work at the computer|the browser service says 410|the relay answers about a dead|several phones|the relay is silent|the answer: (waits|done), told both|a plugin notice$|goal, (over its budget|done)$|review, (clean|a failed turn)$|own status|a second project|browsers of private|odd plugin|a device loses)/;
// The last one lets the servers finish what these chats still cause before other scenes look.
export default process.env.RUN ? [...out.filter((scene) => often.test(scene.name)), { name: 'quiet again', skip: '.', steps: [{ target: '', settle: 4000 }] } satisfies Scene] : out;

// Waits that an extension declares: its service starts, checks and stops them.
import type { Json } from '../../../model.ts';
import type { Ask, Scene, Step } from '../../play.ts';
import { CLOCK, S, T, chat, end, sent, tool, wait } from './kit.ts';

// The service says what a file tells it to, and writes down what it is asked. Row n of a check is for the build
// 7 + n: which waits are checked together hangs on how quickly they started.
const program = `
import http from 'node:http';
import fs from 'node:fs';
http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const at = new URL(req.url, 'http://127.0.0.1').pathname;
  if (at === '/health') { res.end('{"ok":true}'); return; }
  const text = Buffer.concat(parts).toString();
  fs.appendFileSync('/p/project/diary.txt', req.method + ' ' + at + ' ' + text + '\\n');
  const { status = 200, body, rows, plain } = JSON.parse(fs.readFileSync('/p/project/answers.json', 'utf8'))[at.slice(7)] ?? {};
  const answer = rows ? { results: JSON.parse(text).waits.map((one) => ({ id: one.id, ...(one.args?.number ? rows[(one.args.number - 7) % rows.length] : plain ?? rows[0]) })) } : body;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(typeof answer === 'string' ? answer : JSON.stringify(answer ?? {}));
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;
const answers = 'project/answers.json', diary: Step = { look: 'project/diary.txt' };
const quietly = { fired: false };
type Said = Record<string, { status?: number; body?: Json; rows?: Json[]; plain?: Json }>;
const words = (more: Said = {}) => JSON.stringify({ start: { body: { ok: true, state: { n: 1 }, label: 'build 7' } }, check: { rows: [quietly] }, stop: { body: { ok: true } }, ...more });
const say = (more: Said): Step => ({ put: answers, text: words(more) });
const waits: Json[] = [{ id: 'build', title: 'A build', description: 'the build ends', params: { number: { type: 'number', required: true }, name: { type: 'string' }, deep: { type: 'boolean' } }, interval: 10_000, stop: true },
  { id: 'plain', title: 'Anything', description: 'something happens', interval: 10_000 }];
const manifest = (list: Json[]) => JSON.stringify({ name: '@acme/builds', version: '1.0.0', type: 'module', openchamber: { apiVersion: 1, contributes: {
  panel: { id: 'builds', name: 'Builds', icon: 'icon.svg', entry: 'index.html' }, service: { entry: 'service/main.mjs', runtime: 'host' }, waits: list } } });
const files: Record<string, Json> = {
  'ext/builds/package.json': manifest(waits), 'ext/builds/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 1h14v14H1z"/></svg>\n', 'ext/builds/index.html': '<!doctype html><title>Panel</title>\n',
  'ext/builds/service/main.mjs': program, [answers]: words(),
  'data/extensions.json': { paths: ['/p/ext/builds'], installedIds: { '/p/ext/builds': 'builds' }, sources: { '/p/ext/builds': 'zip' }, capabilityGrants: {}, storageIds: { builds: '00000000-0000-4000-8000-000000000001' } },
};
const allow = (granted: string[] = ['service', 'wake']): Ask => ({ method: 'PUT', path: '/api/guests/builds/capabilities', body: { granted } });
const list: Ask = { path: '/api/extension-waits' };
const mine = tool('wait.list');
const start = (args: Json = { number: 7 }, more: Record<string, Json> = {}, from = S): Ask => tool('wait.start', { source: 'builds/build', args, ...more }, { keep: { wait: 'data.waiting.waitId' }, from });
const plain = tool('wait.start', { source: 'builds/plain' }, { keep: { wait: 'data.waiting.waitId' } });
const woken = sent('/synthetic', 20_000);
// No wait is left, or only the plain one.
const gone: Step = { until: { event: '(?=.*extension-waits.updated)(?=.*"waits":\\[\\])' }, within: 20_000 };
const onlyPlain = (status: string): Step => ({ until: { event: `^(?!.*builds/build)(?=.*extension-waits.updated)(?=.*builds/plain)(?=.*"status":"${status}")` }, within: 20_000 });
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `wait-ext-${id}`, bundled: true, clock: CLOCK, chats: [chat(), chat(T)], files, steps, watch: ['^extension-waits\\.json$'], skip: ['^guest-services/'], quiet: ['guests-changed', 'tracker-providers-changed', 'source-control\\.activity'], ...more });

export const scenes: Scene[] = [
  scene('before-consent', [mine, start(), allow(), mine, { path: '/api/guests/builds/enabled', method: 'PUT', body: { enabled: false } }, mine, start()]),
  scene('starts', [allow(), mine, ...([{}, { number: 'x' }, { number: 7, strange: 1 }, { number: 7, deep: 'yes' }, 'x', null] as Json[]).map((args) => start(args)), tool('wait.start', { source: 'builds/missing' }), tool('wait.start', { source: 'nobody/build' }), start(), start({ number: 8, name: 'x', deep: true }), plain, list, mine, tool('wait.stop', { waitId: '{{wait}}' }), wait(500), diary, list]),
  scene('start-answers', [allow(), ...([{ body: { ok: false, error: 'No such build' } }, { body: { ok: false } }, { body: { ok: false, error: '' } }, { body: { ok: true, strange: 1 } }, { body: { ok: true, label: '' } }, { body: { ok: true, label: 'l'.repeat(81) } }, { body: { ok: true, state: 's'.repeat(5000) } }, { body: 'not json' }, { body: [] }, { status: 500, body: {} }, { body: { ok: true } }, { body: { ok: true, label: ' spaced ' } }]).flatMap((answer) => [say({ start: answer }), start()]), list, diary]),
  scene('fires', [allow(), start(), plain, say({ check: { rows: [{ fired: true, summary: 'Build 7 is green' }], plain: quietly } }), woken, onlyPlain('waiting'), list, say({ check: { rows: [quietly], plain: { fired: true, summary: 'It happened' } } }), onlyPlain('waking'), list, end(), gone, list], { skip: ['^guest-services/', '^extension-waits\\.json,
  scene('fires-for-two-chats', [allow(), start(), start({ number: 8 }, {}, T), say({ check: { rows: [{ fired: true, summary: ' One ' }, { fired: true, summary: 'Two' }] } }), { until: { sent: '/synthetic', times: 2 }, within: 20_000 }, gone, gone, list], { apart: true }),
  scene('changes', [allow(), start(), say({ check: { rows: [{ fired: false, state: { n: 2 }, label: 'half done' }] } }), wait(12_000), list, mine, wait(10_000), diary]),
  scene('completes', [allow(), start(), say({ check: { rows: [{ complete: true }] } }), wait(12_000), list, diary]),
  scene('odd-checks', [allow(), start(), start({ number: 8 }), start({ number: 9 }), start({ number: 10 }), say({ check: { rows: [{ fired: true }, { fired: 'maybe' }, { fired: false, label: '' }, { fired: true, summary: 's'.repeat(2001) }] } }), gone, list, mine], { racing: true }),
  scene('missing-rows', [allow(), start(), say({ check: { body: { results: [] } } }), wait(12_000), list, say({ check: { body: { results: [{ id: 'another', fired: true, summary: 'Not mine' }] } } }), wait(10_000), list]),
  scene('failing', [allow(), start(), say({ check: { status: 500, body: {} } }), wait(12_000), list, say({ check: { body: { strange: true } } }), wait(21_000), list, diary]),
  scene('stopped', [allow(), start(), start({ number: 8 }), tool('wait.stop', { waitId: '{{wait}}' }), wait(700), diary, say({ stop: { status: 500, body: {} } }), { method: 'DELETE', path: `/api/extension-waits/sessions/${S}` }, wait(700), diary, list]),
  scene('replaced', [allow(), start(), start({ number: 9 }, { waitId: '{{wait}}' }), list, say({ start: { body: { ok: false, error: 'No' } } }), start({ number: 10 }, { waitId: '{{wait}}' }), list, wait(700), diary]),
  scene('withdrawn', [allow(), start(), allow([]), woken, gone, list]),
  scene('switched-off', [allow(), start(), { path: '/api/guests/builds/enabled', method: 'PUT', body: { enabled: false } }, woken, gone, list]),
  scene('after-a-restart', [allow(), start(), { restart: 'stop' }, list, say({ check: { rows: [{ fired: true, summary: 'Done meanwhile' }] } }), woken, wait(500), list, diary], { deaf: true }),
  scene('chat-gone', [allow(), start(), { opencode: { do: 'emit', type: 'session.deleted', data: { sessionID: S }, directory: '/p/project' }, aside: true }, wait(1000), list, diary]),
  scene('starts-a-workflow', [allow(), { path: '/api/openchamber/workflows/saved?directory=%2Fp%2Fproject', keep: { mark: 'workflows.0.fingerprint' } }, { method: 'POST', path: '/api/openchamber/workflows/saved/triggers', body: { directory: '/p/project', name: 'built', enabled: true, fingerprint: '{{mark}}' } }, wait(700), list,
    say({ check: { rows: [{ fired: true, summary: 'Build 7 is green' }] } }), wait(11_500), say({}), { runs: 'quiet' }, { path: '/api/openchamber/workflows?directory=%2Fp%2Fproject' }, { path: '/api/openchamber/workflows/saved?directory=%2Fp%2Fproject' }, list, diary],
    { flows: true, skip: ['^guest-services/', '^workflow-trigger-claims/'], settings: { agentWorkflowToolEnabled: true }, files: { ...files, 'project/.openchamber/workflows/built.js': "export const meta = { name: 'built', description: 'One sentence', phases: ['Work'], triggers: [{ event: 'builds/build', args: { number: 7 } }] }\nreturn args.trigger" } }),
];
] }),
  scene('fires-for-two-chats', [allow(), start(), start({ number: 8 }, {}, T), say({ check: { rows: [{ fired: true, summary: ' One ' }, { fired: true, summary: 'Two' }] } }), { until: { sent: '/synthetic', times: 2 }, within: 20_000 }, gone, gone, list], { apart: true }),
  scene('changes', [allow(), start(), say({ check: { rows: [{ fired: false, state: { n: 2 }, label: 'half done' }] } }), wait(12_000), list, mine, wait(10_000), diary]),
  scene('completes', [allow(), start(), say({ check: { rows: [{ complete: true }] } }), wait(12_000), list, diary]),
  scene('odd-checks', [allow(), start(), start({ number: 8 }), start({ number: 9 }), start({ number: 10 }), say({ check: { rows: [{ fired: true }, { fired: 'maybe' }, { fired: false, label: '' }, { fired: true, summary: 's'.repeat(2001) }] } }), gone, list, mine], { racing: true }),
  scene('missing-rows', [allow(), start(), say({ check: { body: { results: [] } } }), wait(12_000), list, say({ check: { body: { results: [{ id: 'another', fired: true, summary: 'Not mine' }] } } }), wait(10_000), list]),
  scene('failing', [allow(), start(), say({ check: { status: 500, body: {} } }), wait(12_000), list, say({ check: { body: { strange: true } } }), wait(21_000), list, diary]),
  scene('stopped', [allow(), start(), start({ number: 8 }), tool('wait.stop', { waitId: '{{wait}}' }), wait(700), diary, say({ stop: { status: 500, body: {} } }), { method: 'DELETE', path: `/api/extension-waits/sessions/${S}` }, wait(700), diary, list]),
  scene('replaced', [allow(), start(), start({ number: 9 }, { waitId: '{{wait}}' }), list, say({ start: { body: { ok: false, error: 'No' } } }), start({ number: 10 }, { waitId: '{{wait}}' }), list, wait(700), diary]),
  scene('withdrawn', [allow(), start(), allow([]), woken, gone, list]),
  scene('switched-off', [allow(), start(), { path: '/api/guests/builds/enabled', method: 'PUT', body: { enabled: false } }, woken, gone, list]),
  scene('after-a-restart', [allow(), start(), { restart: 'stop' }, list, say({ check: { rows: [{ fired: true, summary: 'Done meanwhile' }] } }), woken, wait(500), list, diary], { deaf: true }),
  scene('chat-gone', [allow(), start(), { opencode: { do: 'emit', type: 'session.deleted', data: { sessionID: S }, directory: '/p/project' }, aside: true }, wait(1000), list, diary]),
  scene('starts-a-workflow', [allow(), { path: '/api/openchamber/workflows/saved?directory=%2Fp%2Fproject', keep: { mark: 'workflows.0.fingerprint' } }, { method: 'POST', path: '/api/openchamber/workflows/saved/triggers', body: { directory: '/p/project', name: 'built', enabled: true, fingerprint: '{{mark}}' } }, wait(700), list,
    say({ check: { rows: [{ fired: true, summary: 'Build 7 is green' }] } }), wait(11_500), say({}), { runs: 'quiet' }, { path: '/api/openchamber/workflows?directory=%2Fp%2Fproject' }, { path: '/api/openchamber/workflows/saved?directory=%2Fp%2Fproject' }, list, diary],
    { flows: true, skip: ['^guest-services/', '^workflow-trigger-claims/'], settings: { agentWorkflowToolEnabled: true }, files: { ...files, 'project/.openchamber/workflows/built.js': "export const meta = { name: 'built', description: 'One sentence', phases: ['Work'], triggers: [{ event: 'builds/build', args: { number: 7 } }] }\nreturn args.trigger" } }),
];

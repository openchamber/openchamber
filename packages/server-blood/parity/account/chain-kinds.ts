import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Machine, Play } from './play.ts';
import type { Chain } from './steps.ts';
import { board, data, settle, synced, text } from './steps.ts';

const PROJECT = `path_${Buffer.from('/p/project').toString('base64url')}`;
const CONTEXT = `/api/project-context/${PROJECT}`;
const MEMORY = `/api/agent-memory?scope=global&projectId=${PROJECT}`;
const TASKS = `/api/projects/${PROJECT}/scheduled-tasks`;
const home = (at: Machine, name: string) => path.join(at.server.dir, 'home', name);
const put = (file: string, text: string) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
const repository = (at: Machine) => { for (const line of [['init', '-q', '-b', 'main'], ['remote', 'add', 'origin', 'https://github.com/invented/app.git']]) execFileSync('git', line, { cwd: path.join(at.server.dir, 'project') }); };
const task = (id: string, name: string, more: any = {}) => ({ task: { id, name, enabled: true, schedule: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC' }, execution: { prompt: `Do ${name} <now> & here`, providerID: 'stub', modelID: 'alpha' }, ...more } });
const now = async (play: Play, name: string, ...order: Machine[]) => { for (const at of order) await play.send(at, 'POST', '/sync/now', { body: { namespace: name } }); };
const comes = async (play: Play, step: string, at: Machine, target: string, part: string) => play.until(step, at, target, (_, reply) => reply.text.includes(part), 25);

export const kinds = {
  'two computers with one project': async (play) => {
    repository(play.a); repository(play.b);
    for (const at of [play.a, play.b]) { await play.again(at); await play.send(at, 'PUT', '/api/config/settings', { body: { agentMemoryToolEnabled: true } }); }
    await play.ask('recognized', play.a, 'GET', `/api/projects/${PROJECT}/identity`);
    await play.signIn(play.a);
    await play.setUp(play.a);
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.a);
    await synced(play, play.b);
    await board(play, 'status', play.b);
  },
  'notes, todos and plans': async (play) => {
    const made = await play.ask('a note', play.a, 'POST', `${CONTEXT}/notes`, { body: { body: 'First <note> & more' } });
    await play.ask('a todo', play.a, 'POST', `${CONTEXT}/todos`, { body: { id: 'one', text: 'A todo' } });
    const plan = await play.ask('a plan', play.a, 'POST', `${CONTEXT}/plans`, { body: { title: 'A plan', body: 'Step one' } });
    for (const name of ['notes', 'todos', 'plans']) await now(play, name, play.a, play.b);
    await comes(play, 'there', play.b, CONTEXT, 'A plan');
    await play.ask('the plan there', play.b, 'GET', `${CONTEXT}/plans/${plan.body.plan?.id}`);
    await play.ask('the note changes there', play.b, 'PATCH', `${CONTEXT}/notes/${made.body.note?.id}`, { body: { body: 'Changed there' } });
    await play.ask('the todo is done there', play.b, 'PATCH', `${CONTEXT}/todos/one`, { body: { completed: true } });
    await play.ask('the plan changes there', play.b, 'PUT', `${CONTEXT}/plans/${plan.body.plan?.id}`, { body: { raw: '# Renamed there\n\nStep two' } });
    for (const name of ['notes', 'todos', 'plans']) await now(play, name, play.b, play.a);
    await comes(play, 'back here', play.a, CONTEXT, 'Renamed there');
    await play.ask('the note goes', play.a, 'DELETE', `${CONTEXT}/notes/${made.body.note?.id}`);
    await play.ask('the plan goes', play.a, 'DELETE', `${CONTEXT}/plans/${plan.body.plan?.id}`);
    for (const name of ['notes', 'plans']) await now(play, name, play.a, play.b);
    await play.ask('after the end', play.b, 'GET', CONTEXT);
  },
  'a plan changed on both sides': async (play) => {
    const made = (await play.send(play.a, 'POST', `${CONTEXT}/plans`, { body: { title: 'Shared', body: 'Top\n\nMiddle\n\nEnd' } })).body.plan?.id;
    const write = (at: Machine, text: string) => play.send(at, 'PUT', `${CONTEXT}/plans/${made}`, { body: { raw: `# Shared\n\n${text}` } });
    const pause = (on: boolean) => play.send(play.b, 'PUT', '/sync/kinds', { body: { plans: on } });
    const apart = async (here: string, there: string) => {
      await pause(false);
      await write(play.a, here); await write(play.b, there);
      await now(play, 'plans', play.a);
      await pause(true);
      const body = (await play.send(play.b, 'POST', '/sync/now', { body: { namespace: 'plans' } })).body;
      return body?.status?.namespaces?.plans?.conflicts?.[0]?.key ?? 'nothing';
    };
    await now(play, 'plans', play.a, play.b);
    await comes(play, '', play.b, CONTEXT, 'Shared');
    await apart('Top here\n\nMiddle\n\nEnd', 'Top\n\nMiddle\n\nEnd there');
    await now(play, 'plans', play.a);
    for (const at of [play.a, play.b]) await comes(play, `different places: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'End there');
    const key = encodeURIComponent(await apart('Top here\n\nMiddle of one\n\nEnd there', 'Top here\n\nMiddle of two\n\nEnd there'));
    await play.until('the same place', play.b, '/sync/status', (body) => body.status.namespaces.plans.state === 'conflict' && Object.values(body.status.namespaces).every((item: any) => item.state !== 'syncing'), 20);
    const shown = await play.ask('conflict', play.b, 'GET', `/sync/conflict?namespace=plans&key=${key}`);
    const plan = await play.ask('pieces', play.b, 'GET', `/sync/plan-conflict?key=${key}`);
    const answer = { key: decodeURIComponent(key), token: plan.body?.token ?? '', local: plan.body?.local ?? '', text: '# Shared\n\nTop here\n\nMiddle of both\n\nEnd there' };
    await play.ask('with another token', play.b, 'POST', '/sync/plan-resolve', { body: { ...answer, token: 'other' } });
    await play.ask('with another text before', play.b, 'POST', '/sync/plan-resolve', { body: { ...answer, local: 'other' } });
    await play.ask('resolved', play.b, 'POST', '/sync/plan-resolve', { body: answer });
    await play.ask('resolved twice', play.b, 'POST', '/sync/plan-resolve', { body: answer });
    await now(play, 'plans', play.b, play.a);
    for (const at of [play.a, play.b]) await comes(play, `one text: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'Middle of both');
    const again = encodeURIComponent(await apart('One', 'Two'));
    const token = (await play.ask('apart again', play.b, 'GET', `/sync/conflict?namespace=plans&key=${again}`)).body?.token ?? '';
    play.note('another token', token !== shown.body?.token);
    await play.ask('this one stays', play.b, 'POST', '/sync/resolve', { body: { namespace: 'plans', key: decodeURIComponent(again), token } });
    await play.ask('stays twice', play.b, 'POST', '/sync/resolve', { body: { namespace: 'plans', key: decodeURIComponent(again), token } });
    await now(play, 'plans', play.b, play.a);
    for (const at of [play.a, play.b]) await comes(play, `this one: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'Two');
  },
  'memory': async (play) => {
    put(data(play.a, 'memory.json'), JSON.stringify({ version: 1, entries: [{ id: 'm1', title: 'A fact', body: 'It is so', type: 'fact', createdAt: 1, updatedAt: 1 }] }, null, 2));
    await now(play, 'memory', play.a, play.b);
    await comes(play, 'there', play.b, MEMORY, 'A fact');
    await play.ask('changed there', play.b, 'PATCH', `/api/agent-memory/m1?scope=global&projectId=${PROJECT}`, { body: { title: 'A better fact' } });
    await comes(play, 'back by itself', play.a, MEMORY, 'A better fact');
    await play.ask('gone', play.a, 'DELETE', `/api/agent-memory/m1?scope=global&projectId=${PROJECT}`);
    await now(play, 'memory', play.a, play.b);
    await play.ask('after the end', play.b, 'GET', MEMORY);
  },
  'tasks': async (play) => {
    await play.ask('a task', play.a, 'PUT', TASKS, { body: task('task_one', 'one') });
    await play.ask('a paused task', play.a, 'PUT', TASKS, { body: task('task_two', 'two', { enabled: false }) });
    await now(play, 'tasks', play.a, play.b);
    await comes(play, 'there', play.b, TASKS, 'task_two');
    play.file('there', play.b, `projects/${PROJECT}.json`);
    await play.ask('renamed there', play.b, 'PUT', TASKS, { body: task('task_one', 'one renamed', { enabled: false }) });
    await play.ask('turned on there', play.b, 'PUT', TASKS, { body: task('task_two', 'two') });
    await now(play, 'tasks', play.b, play.a);
    await comes(play, 'back here', play.a, TASKS, 'one renamed');
    play.file('back here', play.a, `projects/${PROJECT}.json`);
    await play.ask('deleted here', play.a, 'DELETE', `${TASKS}/task_one`);
    play.file('deleted', play.a, 'projects/.account-sync/deleted-tasks.json');
    await settle(2500);
    await now(play, 'tasks', play.a, play.b);
    await play.ask('after the end', play.b, 'GET', TASKS);
    play.file('deleted after', play.a, 'projects/.account-sync/deleted-tasks.json');
  },
  'personal loops': async (play) => {
    const loop = (name: string, more = '') => `---\nname: ${name}\nenabled: true\ncron: 0 8 * * *\ntimezone: UTC\nmodel: stub/alpha\n${more}---\nLook at ${name}\n`;
    put(home(play.a, '.agents/loops/morning.md'), loop('morning'));
    await now(play, 'tasks', play.a, play.b);
    await play.wait(() => text(home(play.b, '.agents/loops/morning.md')) !== '<missing>', 20);
    play.note('the file there', { text: text(home(play.b, '.agents/loops/morning.md')), mark: text(home(play.b, '.agents/loops/.account-sync/morning.md')) });
    const list = await play.ask('it waits for a person', play.b, 'GET', TASKS);
    const id = list.body.tasks?.find((item: any) => item.loopFile)?.id ?? 'none';
    await play.ask('turned on by a person', play.b, 'PATCH', `${TASKS}/${encodeURIComponent(id)}/loop-file`, { body: { enabled: true } });
    play.note('the mark', text(home(play.b, '.agents/loops/.account-sync/morning.md')));
    put(home(play.b, '.agents/loops/morning.md'), loop('morning', 'check: echo ok\n'));
    await now(play, 'tasks', play.b, play.a);
    await play.wait(() => text(home(play.a, '.agents/loops/morning.md')).includes('check:'), 20);
    play.note('back here', text(home(play.a, '.agents/loops/morning.md')));
    await play.ask('tasks here', play.a, 'GET', TASKS);
    rmSync(home(play.a, '.agents/loops/morning.md'), { force: true });
    await now(play, 'tasks', play.a, play.b);
    await play.wait(() => text(home(play.b, '.agents/loops/morning.md')) === '<missing>', 20);
    play.note('gone there', text(home(play.b, '.agents/loops/morning.md')));
    await play.ask('tasks there', play.b, 'GET', TASKS);
  },
  'folders of chats': async (play) => {
    const folder = (id: string, name: string, at: number) => ({ id, name, sessionIds: ['ses_invented0001'], createdAt: at });
    await play.ask('a folder', play.a, 'POST', '/api/session-folders', { body: { version: 1, foldersMap: { '/p/project': [folder('folder_one', 'Invented', 1700000000000)] }, collapsedFolderIds: ['folder_one'], updatedAt: 1700000000000 } });
    await now(play, 'folders', play.a, play.b);
    await comes(play, 'there', play.b, '/api/session-folders', 'Invented');
    await play.ask('here', play.a, 'GET', '/api/session-folders');
  },
  'drafts': async (play) => {
    await play.ask('a draft', play.a, 'PUT', '/api/session-drafts/draft_one', { body: { directory: '/p/project', projectId: PROJECT, text: 'An unsent message', attachments: [{ id: 'att_one', filename: 'a.txt', mimeType: 'text/plain', size: 5, dataUrl: 'data:text/plain;base64,aGVsbG8=' }] } });
    await now(play, 'drafts', play.a, play.b);
    await comes(play, 'there', play.b, '/api/session-drafts', 'An unsent message');
    await play.ask('its file there', play.b, 'GET', '/api/session-drafts/draft_one/attachments/att_one');
    await play.ask('changed there', play.b, 'PUT', '/api/session-drafts/draft_one', { body: { directory: '/p/project', projectId: PROJECT, text: 'Changed there', attachments: [{ id: 'att_one', filename: 'a.txt', mimeType: 'text/plain', size: 5 }] } });
    await now(play, 'drafts', play.b, play.a);
    await comes(play, 'back here', play.a, '/api/session-drafts', 'Changed there');
    await play.ask('sent', play.a, 'DELETE', '/api/session-drafts/draft_one');
    await now(play, 'drafts', play.a, play.b);
    await play.until('after the end', play.b, '/api/session-drafts', (_, reply) => !reply.text.includes('Changed there'), 15);
  },
  'looks and prompts': async (play) => {
    const theme = JSON.parse(readFileSync(path.join(play.options.old, 'packages/ui/src/lib/theme/themes/aura-dark.json'), 'utf8'));
    theme.metadata = { ...theme.metadata, id: 'invented-dark', name: 'Invented' };
    await play.ask('a theme', play.a, 'POST', '/api/config/themes', { body: { theme } });
    await play.ask('a prompt', play.a, 'PUT', '/api/magic-prompts/git.commit.generate.instructions', { body: { text: 'Write it short' } });
    await play.ask('a git identity', play.a, 'POST', '/api/git/identities', { body: { id: 'work', name: 'Work', userName: 'Invented', userEmail: 'work@example.invalid' } });
    for (const name of ['themes', 'magic-prompts', 'profile', 'secrets']) await now(play, name, play.a, play.b);
    await comes(play, 'the theme there', play.b, '/api/config/themes', '"Invented"');
    await comes(play, 'the prompt there', play.b, '/api/magic-prompts', 'Write it short');
    await comes(play, 'the identity there', play.b, '/api/git/identities', 'work@example.invalid');
  },
  'settings of OpenCode': async (play) => {
    await play.ask('a server of tools', play.a, 'POST', '/api/config/mcp/invented', { body: { type: 'remote', url: 'https://tools.test/mcp', headers: { 'x-key': 'invented-header-secret' }, scope: 'user' } });
    await play.ask('a plugin file', play.a, 'POST', '/api/config/plugins/file', { body: { name: 'invented.js', fileName: 'invented.js', content: 'export default async () => ({});\n', scope: 'user' } });
    await play.ask('a catalog', play.a, 'PUT', '/api/config/skills-catalog-settings', { body: { skillCatalogs: [{ id: 'custom:invented', label: 'Invented', source: 'invented/skills' }] } });
    for (const name of ['mcp', 'plugins', 'skill-catalogs', 'opencode-config']) await now(play, name, play.a, play.b);
    await comes(play, 'the tools there', play.b, '/api/config/mcp', 'invented');
    await settle(2000);
    const all = (at: Machine) => Object.fromEntries((existsSync(home(at, '.config/opencode')) ? readdirSync(home(at, '.config/opencode'), { recursive: true }).map(String) : []).filter((name) => /\.(jsonc?|[jt]s)$/.test(name) && !name.includes('node_modules')).sort().map((name) => [name, text(home(at, `.config/opencode/${name}`)).slice(0, 1500)]));
    play.note('files here', all(play.a));
    play.note('files there', all(play.b));
    await play.ask('the catalog there', play.b, 'GET', '/api/config/settings');
  },
  'ssh keys and sign-ins': async (play) => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'invented', '-f', path.join(play.a.server.dir, 'tmp/key')]);
    mkdirSync(home(play.a, '.ssh'), { recursive: true, mode: 0o700 });
    writeFileSync(home(play.a, '.ssh/id_invented'), readFileSync(path.join(play.a.server.dir, 'tmp/key')), { mode: 0o600 });
    writeFileSync(home(play.a, '.ssh/id_invented.pub'), readFileSync(path.join(play.a.server.dir, 'tmp/key.pub')));
    const found = await play.ask('found here', play.a, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'discover' } });
    const key = (found.body.candidates ?? [])[0];
    await play.ask('taken over', play.a, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'import', candidateId: key?.id ?? key?.candidateId ?? 'none', expectedFingerprint: key?.fingerprint ?? 'none', confirmed: true } });
    for (const at of [play.a, play.b]) await play.ask('turned on', at, 'PUT', '/sync/kinds', { body: { 'ssh-keys': true } });
    await now(play, 'ssh-keys', play.a, play.b);
    await board(play, 'status', play.b);
    await play.ask('the key there', play.b, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'inventory' } });
    await play.ask('sign-ins', play.b, 'GET', '/sign-ins');
  },
  'extensions': async (play) => {
    await play.ask('none yet', play.b, 'GET', '/api/guests');
    await now(play, 'extensions', play.a, play.b);
    await board(play, 'status', play.b);
  },
  'what both hold at the end': async (play) => {
    for (const at of [play.a, play.b]) { await now(play, 'profile', at); await board(play, 'status', at); play.files('files', at, 'account-sync'); }
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
  },
} satisfies Chain;


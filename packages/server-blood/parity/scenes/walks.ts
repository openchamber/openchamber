// A walkthrough of a change request reads its text and its files from the Git host, with the account of the request
// and without a saved binding of the folder. Each host answers in its own way.
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { account, context, look, ok, repository, scene, signedIn, url, type Provider } from '../scm/build.ts';

const head = 'a'.repeat(40), base = 'b'.repeat(40), from = 'c'.repeat(40), old = 'd'.repeat(40);
const patch = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n';
const text = (value: string): Answer => ({ text: value, headers: { 'content-type': 'text/plain' } });
const gerrit = (value: Json): Answer => ({ text: `)]}'\n${JSON.stringify(value)}`, headers: { 'content-type': 'application/json' } });
const b64 = (value: string) => Buffer.from(value).toString('base64');
const mail = `From ${head} Mon Sep 17 00:00:00 2001\nFrom: Ann <ann@example.com>\nSubject: [PATCH] Change\n\nWords\n---\n\n${patch}-- \n2.40.1\n\n`;
const sides = { head: { sha: head, ref: 'feature' }, base: { sha: base, ref: 'main' }, merge_base: from, number: 3 };
type World = Record<string, Answer | Answer[]>;
const hub = 'https://api.github.com/repos/acme/widget', lab = 'https://gitlab.com/api/v4/projects/acme%2Fwidget', tea = 'https://gitea.example.com/api/v1/repos/acme/widget',
  berg = 'https://codeberg.org/api/v1/repos/acme/widget', ger = 'https://gerrit.example.com/a/changes/acme%2Fwidget~3';
const gitea = (at: string): World => ({ [`GET ${at.replace(/\/repos.*/, '')}/version`]: ok({ version: '1.22.3' }), [`GET ${at}`]: ok({ id: 10, name: 'widget', full_name: 'acme/widget', owner: { id: 1, login: 'acme' }, parent: { full_name: 'up/widget' } }),
  [`GET ${at}/pulls/3.diff`]: text(patch), [`GET ${at}/pulls/3`]: ok(sides), [`GET ${at}/raw/src/a.ts?*`]: text('words\n') });
// GitHub gives the text and the data of a pull request at one address, so `texts` says which one a scene asks for.
const hosts: Record<Provider, { data: World; texts?: World }> = {
  github: { data: { [`GET ${hub}`]: ok({ id: 10, name: 'widget', full_name: 'acme/widget', owner: { id: 1, login: 'acme' }, parent: { id: 11, name: 'widget', full_name: 'up/widget', owner: { id: 2, login: 'up' } } }), [`GET ${hub}/pulls/3`]: ok(sides),
    [`GET ${hub}/compare/${base}...${head}`]: ok({ merge_base_commit: { sha: from } }), [`GET ${hub}/contents/src%2Fa.ts?ref=${from}`]: text('before\n'), [`GET ${hub}/contents/src%2Fa.ts?ref=${head}`]: text('after\n'),
    [`GET ${hub}/contents/src%2Fold.ts?ref=${from}`]: text('older\n'), [`GET ${hub}/contents/a.png?*`]: ok({ sha: old }), [`GET ${hub}/git/blobs/${old}`]: ok({ encoding: 'base64', content: `${b64('picture')}\n` }) },
  texts: { [`GET ${hub}/pulls/3`]: text(patch), [`GET ${hub.replace('acme/', 'up/')}/pulls/3`]: text(patch.replaceAll('a.ts', 'up.ts')), [`GET ${hub.replace('acme/', 'else/')}/pulls/3`]: text(patch) } },
  gitlab: { data: { [`GET ${lab}`]: ok({ id: 10, path: 'widget', path_with_namespace: 'acme/widget', namespace: { full_path: 'acme' } }), [`GET ${lab}/merge_requests/3/diffs?*`]: ok([
    { old_path: 'src/a.ts', new_path: 'src/a.ts', a_mode: '100644', b_mode: '100644', diff: '@@ -1 +1 @@\n-old\n+new\n' }, { old_path: 'x', new_path: 'y', renamed_file: true, a_mode: '100644', b_mode: '100755', diff: '' },
    { old_path: 'n', new_path: 'n', new_file: true, b_mode: '100644', diff: '@@ -0,0 +1 @@\n+new' }, { old_path: 'g', new_path: 'g', deleted_file: true, a_mode: '100644', diff: '@@ -1 +0,0 @@\n-gone\n' }]),
  [`GET ${lab}/merge_requests/3`]: ok({ id: 103, iid: 3, diff_refs: { base_sha: from, head_sha: head, start_sha: base } }), [`GET ${lab}/repository/files/src%2Fa.ts/raw?*`]: text('words\n'), [`GET ${lab}/repository/files/src%2Fold.ts/raw?*`]: text('older\n') } },
  gitea: { data: gitea(tea) }, forgejo: { data: gitea(berg) },
  gerrit: { data: { [`GET ${ger}?*`]: gerrit({ id: 'acme%2Fwidget~3', project: 'acme/widget', _number: 3, status: 'NEW', branch: 'main', change_id: `I${head}`, current_revision: head, revisions: { [head]: { _number: 2 }, [old]: { _number: 1 } } }),
    [`GET ${ger}/revisions/${head}/patch`]: text(b64(mail)), [`GET ${ger}/revisions/${old}/patch`]: text(b64(mail.replaceAll('new', 'newer'))),
    [`GET ${ger}/revisions/${head}/files/src%2Fa.ts/content`]: text(b64('after\n')), [`GET ${ger}/revisions/${head}/files/src%2Fa.ts/content?parent=1`]: text(b64('before\n')) } },
};

const out: Scene[] = [];
const diff = (source: Record<string, Json> = {}): [string, Json, Record<string, string>] => ['pr-diff', { kind: 'pr', number: 3, ...source }, {}];
const file = (more: Record<string, string> = {}, source: Record<string, Json> = {}): [string, Json, Record<string, string>] => ['pr-file', { kind: 'pr', number: 3, ...source }, { path: 'src/a.ts', status: 'M', ...more }];
const texts = [diff(), diff({ sourceRepo: { owner: 'acme', repo: 'widget' } }), diff({ sourceRepo: { owner: 'up', repo: 'widget' } }), diff({ sourceRepo: { owner: 'else', repo: 'widget' } }), diff({ sourceRepo: { owner: 'else', repo: 'widget' }, linked: true }),
  diff({ revision: head }), diff({ revision: old }), diff({ revision: 'x' }), diff({ number: 4 })];
const files = [file(), file({ status: 'R', previousPath: 'src/old.ts' }), file({ status: 'A' }), file({ status: 'D' }), file({ path: 'a.png', binary: 'true' }), file({ path: 'nothing.ts' }), file({}, { revision: old }), file({}, { number: 4 })];
Object.entries(hosts).forEach(([name, { data, texts: others }], i) => {
  const provider = name as Provider, one = account(provider, 8900 + i);
  const walk = ([path, source, more]: [string, Json, Record<string, string>], changed: Record<string, string> = {}): Step => ({ target: `/api/walkthrough/${path}?${new URLSearchParams({
    ...Object.fromEntries(Object.entries(context(provider, one)).map(([key, value]) => [key, String(value)])), source: JSON.stringify(source), ...more, ...changed }).toString().replace('%7B%7Brepository%7D%7D', '{{repository}}')}` });
  const has = { ...repository({ origin: url(provider) }), ...signedIn([[provider, one]]) };
  // The old server remembers the model list for a while, so only its first generation asks for it. Both sides of a file
  // are read at once there, and the second read may still go out when the first failed.
  const play = (title: string, steps: Step[], world: World) => out.push({ ...scene(`walks: ${provider}, ${title}`, [look, ...steps], { files: has, world, skip: '^GET /api/model' }), loose: true });
  const make: Step = { method: 'POST', target: '/api/walkthrough/generate', body: { ...(context(provider, one) as unknown as Record<string, Json>), source: { kind: 'pr', number: 3 }, providerID: 'openai', modelID: 'gpt-5' }, settle: 400 };
  play('the text', texts.map((ask) => walk(ask)), { ...data, ...others });
  play('the files', files.map((ask) => walk(ask)), data);
  play('another context', [walk(diff(), { accountId: 'nobody' }), walk(diff(), { bindingRevision: '4' }), walk(diff(), { bindingRevision: 'x' }), walk(diff(), { repositoryId: 'x' }), walk(diff(), { primaryRemote: 'none' }),
    walk(diff(), { instance: 'https://else.example' }), walk(diff(), { provider: 'nobody' }), walk(diff(), { directory: '/p/nothing' })], { ...data, ...others });
  // The proxy of the settings is for other services: Git hosts are asked past it, here past one nobody runs.
  const saved = (outboundProxyUrl: string): Step => ({ method: 'PUT', target: '/api/config/settings', body: { outboundProxyUrl }, settle: 100, blind: true });
  out.push({ ...scene(`walks: ${provider}, a dead proxy in the settings`, [look, saved('http://proxy.example.com:9'), walk(diff()), walk(file()), saved('')],
    { files: has, world: { ...data, ...others }, skip: '^GET /api/model|^preferences' }), loose: true });
  // `linked` belongs to the source. Beside it the word opens nothing.
  const { primaryRemote: _, ...loose } = context(provider, one) as unknown as Record<string, Json>;
  out.push({ ...scene(`walks: ${provider}, linked without a remote`, [look, { ...make, body: { ...(make.body as Record<string, Json>), ...loose, primaryRemote: '', linked: true, source: { kind: 'pr', number: 3, linked: true } } }],
    { files: { ...repository({}), ...signedIn([[provider, one]]) }, world: { ...data, ...others }, skip: '^GET /api/model' }), loose: true });
  for (const [title, answer] of Object.entries({ 401: { status: 401, json: { message: 'Bad credentials' } }, 403: { status: 403, json: { message: 'No' } }, 404: { status: 404, json: { message: 'Not Found' } }, 500: { status: 500, text: 'later' }, 'not a diff': { text: '<html>' }, empty: { text: '' } } as Record<string, Answer>))
    play(title, [walk(diff()), walk(file()), ...(title === 'empty' ? [make] : [])], Object.fromEntries(Object.keys({ ...data, ...others }).map((key) => [key, answer])));
});
export default out;

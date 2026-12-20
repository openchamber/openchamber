import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { themeFixture, writeFixtureFile } from '../library-fixture.js';
import { check, eventually, startStand, type StandInstance } from '../stand.js';

const stand = await startStand();
try {
  const [a, b] = stand.instances;
  if (!a || !b) throw new Error('Expected two server instances');
  const sync = async (namespace: string) => {
    await a.syncNow(namespace);
    await b.syncNow(namespace);
  };
  await Promise.all([a.syncNow(), b.syncNow()]);

  const themes = '/api/config/themes';
  const initialTheme = themeFixture('Stand theme');
  const { theme } = await a.api<{ theme: { metadata: { id: string } } }>(themes, { body: { theme: initialTheme } });
  const themeId = theme.metadata.id;
  const getThemes = (instance: StandInstance) => instance.api<{ themes: { metadata: { id: string; name: string } }[] }>(themes);
  await sync('themes');
  check((await getThemes(b)).themes.some(({ metadata }) => metadata.id === themeId), 'theme import reaches the second theme picker');
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
  const themeFile = path.join(a.dataDir, 'themes', `${themeId}.json`);
  await writeFixtureFile(path.join(a.dataDir, 'themes', 'library.png'), image);
  await fs.writeFile(themeFile, JSON.stringify({
    ...initialTheme,
    metadata: { ...initialTheme.metadata, id: themeId, name: 'Theme edited in an editor' },
    background: { image: 'library.png' },
  }));
  await eventually(async () => (await getThemes(b)).themes.some(({ metadata }) => metadata.name === 'Theme edited in an editor'), 'theme editor changes sync through the watcher');
  await eventually(async () => {
    const response = await fetch(`${b.url}${themes}/${themeId}/background-image`);
    return response.ok && Buffer.from(await response.arrayBuffer()).equals(image);
  }, 'theme background bytes reach the second server');
  const replacement = Buffer.concat([image, Buffer.from('new background')]);
  await writeFixtureFile(path.join(a.dataDir, 'themes', 'replacement.png'), replacement);
  await fs.writeFile(themeFile, JSON.stringify({
    ...initialTheme,
    metadata: { ...initialTheme.metadata, id: themeId, name: 'Theme with replacement background' },
    background: { image: 'replacement.png' },
  }));
  await sync('themes');
  const replaced = await fetch(`${b.url}${themes}/${themeId}/background-image`);
  check(replaced.ok && Buffer.from(await replaced.arrayBuffer()).equals(replacement), 'theme and renamed background replace together');

  const magic = '/api/magic-prompts';
  await a.api(`${magic}/fixture.instructions`, { method: 'PUT', body: { text: 'Stand global prompt' } });
  await sync('magic-prompts');
  check((await b.api<{ overrides: Record<string, string> }>(magic)).overrides['fixture.instructions'] === 'Stand global prompt', 'global magic prompt crosses');

  const snippet = '/api/config/snippets/library-stand';
  await a.api(snippet, { body: { scope: 'global', content: 'Stand snippet' } });
  await sync('snippets');
  check((await b.api<{ content: string }>(snippet)).content === 'Stand snippet', 'global snippet crosses');

  for (const namespace of ['agents', 'commands'] as const) {
    const route = `/api/config/${namespace}/library-stand`;
    const queryA = { directory: a.home };
    const queryB = { directory: b.home };
    const body = namespace === 'agents'
      ? { scope: 'user', description: 'Library agent', prompt: 'Stand agent prompt' }
      : { scope: 'user', description: 'Library command', template: 'Stand command template' };
    await a.api(route, { body, query: queryA });
    await sync(namespace);
    const configuration = (await b.api(`${route}/config`, { query: queryB }));
    check(JSON.stringify(configuration).includes('Library'), `global ${namespace} cross`);
    const file = path.join(a.openCodeConfigDir, namespace, 'library-stand.md');
    await fs.appendFile(file, '\nText typed in an editor.\n');
    await eventually(async () => JSON.stringify(await b.api(`${route}/config`, { query: queryB })).includes('Text typed in an editor'), `${namespace} editor changes sync through the watcher`);
  }
  const big = path.join(a.openCodeConfigDir, 'agents', 'library-large.md');
  await writeFixtureFile(big, Buffer.alloc(6_000_000, 'x'));
  await sync('agents');
  const { status } = await a.api<{ status: { namespaces: Record<string, { skipped: { key: string; reason: string }[] }> } }>('/api/openchamber-account/sync/status');
  check(status.namespaces.agents?.skipped.some((item) => item.key === 'global/library-large.md' && item.reason === 'too-large') === true, 'the 6 MB agent is listed as skipped');
  check(await fs.stat(path.join(b.openCodeConfigDir, 'agents', 'library-large.md')).then(() => false, () => true), 'the 6 MB agent does not reach the second server');

  const skill = '/api/config/skills/library-stand';
  await a.api(skill, { query: { directory: a.home }, body: { scope: 'user', source: 'opencode', description: 'Library skill', content: 'Stand skill body' } });
  await sync('skills');
  const listSkills = (instance: StandInstance) => instance.api<{ skills: { name: string; description: string }[] }>('/api/config/skills', { query: { directory: instance.home } });
  check((await listSkills(b)).skills.some((entry) => entry.name === 'library-stand' && entry.description === 'Library skill'), 'authored skill reaches the second server');

  const git = async (...args: string[]) => (await promisify(execFile)('git', args, { cwd: a.home })).stdout.trim();
  await git('init', '-b', 'main', 'source');
  const source = 'https://library.invalid/example/repository';
  const clone = path.join(a.home, 'source');
  const repos = [a, b].map((instance) => path.join(instance.home, 'repository.git'));
  for (const [index, instance] of [a, b].entries()) {
    const repo = repos[index];
    if (!repo) throw new Error('Expected a local bare repository');
    await git('init', '--bare', repo);
    await fs.writeFile(path.join(instance.home, '.gitconfig'), `[url "file://${repo}"]\n\tinsteadOf = ${source}.git\n`);
  }
  const publish = async (label: string) => {
    await writeFixtureFile(path.join(clone, 'library-pinned', 'SKILL.md'), `---\nname: library-pinned\ndescription: ${label}\n---\n${label}\n`);
    await git('-C', clone, 'add', '.');
    await git('-C', clone, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', label);
    for (const repo of repos) await git('--git-dir', repo, 'fetch', clone, 'main:main');
    return git('-C', clone, 'rev-parse', 'HEAD');
  };
  const commit = await publish('Pinned original');
  const installed = await a.api<{ installed: { commit: string }[] }>('/api/config/skills/install', {
    body: { source: `${source}#main`, scope: 'user', targetSource: 'opencode', selections: [{ skillDir: 'library-pinned' }] },
  });
  check(installed.installed[0]?.commit === commit, 'skill install records the resolved Git commit');
  await publish('New branch tip');
  await sync('skills');
  check((await listSkills(b)).skills.some((entry) => entry.name === 'library-pinned' && entry.description === 'Pinned original'), 'second server reinstalls the pinned skill commit after the branch advances');

  const plugins = '/api/config/plugins';
  const pluginName = 'library-stand.ts';
  await a.api(`${plugins}/file`, { body: { scope: 'user', fileName: pluginName, content: 'export default async () => ({});\n' } });
  await a.api(`${plugins}/entry`, { body: { scope: 'user', spec: 'library-fixture@1.2.3' } });
  await sync('plugins');
  const id = Buffer.from(`file:user:${pluginName}`).toString('base64url');
  const bPlugin = await b.api(`${plugins}/file/${id}`);
  check(JSON.stringify(bPlugin).includes('export default'), 'plugin file reaches the second server');
  const listedPlugins = (instance: StandInstance) => instance.api<{ entries: { spec: string }[]; files: { id: string; switchState?: string }[] }>(plugins);
  check((await listedPlugins(b)).entries.some(({ spec }) => spec === 'library-fixture@1.2.3'), 'installed plugin ref reaches the second server');
  await a.api(`${plugins}/file/${id}/enabled`, { method: 'PUT', body: { enabled: false } });
  await sync('plugins');
  check((await listedPlugins(a)).files.find((file) => file.id === id)?.switchState === 'off'
    && (await listedPlugins(b)).files.find((file) => file.id === id)?.switchState === 'on', 'absolute-path plugin switch stays on the first server');

  const settings = '/api/config/settings';
  const catalog = { id: 'library-stand', label: 'Stand catalog', source: 'fixture/library', gitIdentityId: 'private-local-id' };
  await a.api(settings, { method: 'PUT', body: { skillCatalogs: [catalog] } });
  await sync('skill-catalogs');
  const settingsB = await b.api<{ skillCatalogs?: { id: string; label: string; gitIdentityId?: string }[] }>(settings);
  const copied = settingsB.skillCatalogs?.find(({ id }) => id === catalog.id);
  check(copied?.label === catalog.label && copied.gitIdentityId === undefined, 'skill catalog crosses without its machine-local git identity');
  await b.api(settings, { method: 'PUT', body: { skillCatalogs: [{ ...copied, gitIdentityId: 'second-local-id' }] } });
  await a.api(settings, { method: 'PUT', body: { skillCatalogs: [{ ...catalog, label: 'Edited catalog' }] } });
  await sync('skill-catalogs');
  const updated = (await b.api<typeof settingsB>(settings)).skillCatalogs?.find(({ id }) => id === catalog.id);
  check(updated?.label === 'Edited catalog' && updated.gitIdentityId === 'second-local-id', 'catalog update keeps the second server’s identity');
} finally {
  await stand.stop();
}

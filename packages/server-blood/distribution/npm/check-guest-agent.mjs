import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const dir = await fs.mkdtemp(join(tmpdir(), 'guest-agent-'));
async function exercise(path) {
  const api = await import(pathToFileURL(path).href);
  const plugin = join(dir, 'plugin');
  await fs.mkdir(plugin, { recursive: true });
  await fs.writeFile(join(plugin, 'index.js'), 'export default async () => ({})');
  const block = { name: 'AskIssue', args: ['title', 'body'], jsonArgs: ['body'], description: 'Ask', answers: true };
  const guest = { name: 'Notes', id: 'notes', packageRoot: dir, skills: 'skills', opencodePlugin: 'plugin',
    capabilityGrants: ['instructions', 'skills', 'opencodePlugin', 'blocks'], blocks: [block, { ...block, description: 'duplicate' }] };
  const context = api.createGuestAgentContext({
    listGuests: async () => [guest, { ...guest, enabled: false, id: 'inactive' }],
    instructions: { forDirectory: async (folder, ids) => {
      assert.equal(folder, dir);
      assert.deepEqual([...ids], ['notes']);
      return [{ guestId: 'notes', text: 'Example' }];
    } },
  });
  const text = await context.instructionText(dir);
  assert.match(text, /AskIssue\(title: string, body: json\): Ask/);
  assert(!text.includes('duplicate'));
  assert.deepEqual(await context.pluginDirectories(), [plugin]);
  assert.deepEqual(await context.pluginEntries(), [plugin]);
  assert.deepEqual(await context.skillDirectories(), [join(dir, 'skills')]);
  const skill = await api.materializeAuthoringSkill({ instanceDir: dir, fsPromises: fs, openchamberVersion: '2.12.1-canary.3' });
  const contents = await fs.readFile(join(skill.skillsRoot, 'openchamber-extensions/SKILL.md'), 'utf8');
  assert(contents.includes('2.12.1-canary.3'));
  return { text, contents, skill, command: api.EXTENSION_AUTHORING_COMMAND };
}
try {
  const actual = await exercise(require.resolve('@openchamber/web/server/lib/guests/agent-context.js'));
  await fs.rm(join(dir, 'skills'), { recursive: true });
  assert.deepEqual(actual, await exercise(resolve(reference, 'lib/guests/agent-context.js')));
  console.log('Extension blocks, active instructions, plugin paths and pinned authoring skill match');
} finally { await fs.rm(dir, { recursive: true, force: true }); }

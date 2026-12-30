// What the cursors of `lib/opencode/messageCursor.ts` read, asked of the bundled OpenCode server itself.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OpenCode } from '@opencode/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newerMessagesCursor, olderMessagesCursor } from '../../../../ui/src/lib/opencode/messageCursor';

const webRoot = fileURLToPath(new URL('../../../', import.meta.url));
let home;
let server;
let client;
let sessionID;
let ids;

beforeAll(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-cursor-'));
  const work = path.join(home, 'work');
  fs.mkdirSync(work);
  // Its own empty home, a database in memory and no network: nothing of this machine is read.
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home,
    XDG_DATA_HOME: path.join(home, 'data'), XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_STATE_HOME: path.join(home, 'state'), XDG_CACHE_HOME: path.join(home, 'cache'),
    OPENCODE_DB: ':memory:', OPENCODE_PASSWORD: 'test', OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DISABLE_FFF: '1',
  };
  server = spawn(process.execPath, ['--input-type=module', '-e',
    "(await import('./opencode-server/server.mjs')).run({ mode: 'stdio', version: 'test', cors: [], port: 0 })"],
  { cwd: webRoot, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let errors = '';
  server.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-4000); });
  const url = await new Promise((resolve, reject) => {
    let out = '';
    server.stdout.on('data', (chunk) => {
      out += chunk;
      const found = out.match(/"url":"([^"]+)"/);
      if (found) resolve(found[1]);
    });
    server.on('exit', (code) => reject(new Error(`OpenCode server ended with ${code}: ${errors}`)));
  });
  client = OpenCode.make({ baseUrl: url, headers: { authorization: `Basic ${Buffer.from('opencode:test').toString('base64')}` } });
  sessionID = (await client.session.create({ location: { directory: work } })).id;
  // A shell command is a message that needs no model.
  for (let index = 0; index < 6; index += 1) await client.session.shell({ sessionID, command: `echo ${index}` });
  ids = (await client.message.list({ sessionID, order: 'asc' })).data.map((message) => message.id);
}, 60_000);

afterAll(() => {
  server?.kill();
  if (home) fs.rmSync(home, { recursive: true, force: true });
});

const read = async (cursor, limit) => (await client.message.list({ sessionID, cursor, limit })).data.map((message) => message.id);

it('reads the messages before an anchor newest first and those after it oldest first', async () => {
  expect(ids).toHaveLength(6);
  expect(await read(olderMessagesCursor(ids[2]), 5)).toEqual([ids[1], ids[0]]);
  expect(await read(newerMessagesCursor(ids[2]), 2)).toEqual([ids[3], ids[4]]);
  expect(await read(newerMessagesCursor(ids[4]), 2)).toEqual([ids[5]]);
  expect(await read(newerMessagesCursor(ids[5]), 2)).toEqual([]);
});

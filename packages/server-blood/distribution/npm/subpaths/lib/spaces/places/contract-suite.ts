import { request as httpRequest } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXT_UNCARRIABLE } from '../code-transfer.js';
import { createSpaceId, hashProjectDirectory } from '../labels.js';
import { runCommand } from '../run-command.js';
import { REQUIRED_PLACE_METHODS } from './registry.js';
import type { Duplex } from 'node:stream';
import type { ContractPlace, runPlaceContractSuite as Run } from '../../../../contracts/lib/spaces/places/contract-suite.js';
export type { ContractPlace, PlaceContractSuiteOptions } from '../../../../contracts/lib/spaces/places/contract-suite.js';

const hostname = ['cat', '/etc/hostname'];
const gate = { target: 'gatekeeper' };
const get = (stream: Duplex, path: string) => new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
  httpRequest({ path, headers: { host: '127.0.0.1' }, createConnection: () => stream }, response => {
    let body = '';
    response.setEncoding('utf8').on('data', (text: string) => { body += text; }).on('end', () => resolve({ status: response.statusCode, body }));
  }).on('error', reject).end();
});

export const runPlaceContractSuite: typeof Run = (title, { enabled = true, setup }) => {
  describe.skipIf(!enabled)(`place contract: ${title}`, () => {
    const id = createSpaceId();
    const identity = { id, name: 'Contract suite, a=b', project: hashProjectDirectory('/contract/suite/project'), created: new Date().toISOString() };
    const spec = { ...identity, memoryBytes: 536870912 };
    let place: ContractPlace;
    let dispose = async () => {};
    const listed = async () => (await place.list()).find(space => space.id === id);
    beforeAll(async () => { ({ place, dispose } = await setup()); });
    afterAll(() => dispose());

    it('has an id and every operation', () => {
      expect(place.id).toMatch(/\S/);
      for (const method of REQUIRED_PLACE_METHODS) expect(place[method]).toBeInstanceOf(Function);
    });
    it('is available', async () => { expect(await place.check()).toMatchObject({ available: true }); });
    it('creates a space that verifies clean', async () => {
      await place.create(spec);
      expect(await place.verify(id)).toEqual([]);
    }, 1500000);
    it('lists the space as running, with what it was created with', async () => {
      expect(await listed()).toEqual({ ...identity, state: 'running', stoppedIdle: false, gatekeeperRunning: true, orphans: [], damaged: false, missing: [] });
    });
    it('refuses to create the same space again, and leaves it alone', async () => {
      await expect(place.create(spec)).rejects.toMatchObject({ code: 'space_name_taken' });
      expect(await listed()).toMatchObject({ state: 'running' });
    });
    it('runs commands as uid 1000', async () => { expect(await place.exec(id, ['id', '-u'])).toMatchObject({ code: 0, stdout: '1000\n' }); });
    it('runs a command in the gatekeeper, which is a container of its own', async () => {
      const inner = await place.exec(id, hostname);
      const outer = await place.exec(id, hostname, gate);
      for (const { code, stdout } of [inner, outer]) {
        expect(code).toBe(0);
        expect(stdout.trim()).not.toBe('');
      }
      expect(outer.stdout.trim()).not.toBe(inner.stdout.trim());
      const work = ['test', '-d', `/spaces/${id}`];
      expect(await place.exec(id, work)).toMatchObject({ code: 0 });
      expect((await place.exec(id, work, gate)).code).not.toBe(0);
      expect(await place.exec(id, ['id', '-u'], gate)).toMatchObject({ code: 0, stdout: '1000\n' });
    });
    it('knows the two exec targets and no others', async () => {
      for (const target of ['setup', 'host', '', 'space-old']) {
        await expect(place.exec(id, ['id', '-u'], { target })).rejects.toMatchObject({ code: 'invalid_exec_target' });
      }
    });
    it('hands out an argv that runs a command in the space container', async () => {
      const argv = await place.execArgv(id);
      for (const arg of argv) {
        expect(arg).toEqual(expect.any(String));
        expect(arg).not.toBe('');
        expect(arg).not.toMatch(EXT_UNCARRIABLE);
      }
      const [file, ...args] = argv;
      if (file === undefined) throw new TypeError('Missing place command executable');
      const { code, stdout } = await runCommand(file, [...args, ...hostname], { timeoutMs: 60000 });
      expect(code).toBe(0);
      expect(stdout).toBe((await place.exec(id, hostname)).stdout);
      expect(stdout).not.toBe((await place.exec(id, hostname, gate)).stdout);
    });
    it('connects to the server inside the space', async () => {
      const stream = await place.connect(id);
      const { status, body } = await get(stream, '/health');
      expect(status).toBe(200);
      expect(JSON.parse(body)).toMatchObject({ isOpenCodeReady: true });
      const closed = new Promise(resolve => stream.once('close', resolve));
      stream.destroy();
      await closed;
    });
    it('stops the space and lists it as exited', async () => {
      await place.stop(id);
      expect(await listed()).toMatchObject({ state: 'exited', stoppedIdle: false, gatekeeperRunning: false });
    });
    it('connects to no stopped space', async () => { await expect(place.connect(id)).rejects.toMatchObject({ code: 'space_not_running' }); });
    it('hands out no argv for a stopped space', async () => { await expect(place.execArgv(id)).rejects.toMatchObject({ code: 'space_not_running' }); });
    it('starts the space again', async () => {
      await place.start(id);
      expect(await listed()).toMatchObject({ state: 'running' });
      expect(await place.verify(id)).toEqual([]);
    });
    it('removes the space and leaves no labelled resource behind', async () => {
      expect((await place.remove(id)).failed).toEqual([]);
      expect(await listed()).toBeUndefined();
    });
    it('removes the gatekeeper with the space', async () => {
      for (const options of [gate, undefined]) await expect(place.exec(id, hostname, options)).rejects.toThrow();
    });
    it('hands out no argv for a space that is gone', async () => { await expect(place.execArgv(id)).rejects.toThrow(); });
    it('connects to no space that is gone', async () => { await expect(place.connect(id)).rejects.toThrow(); });
    it('treats removing a missing space as done', async () => { expect(await place.remove(id)).toEqual({ removed: [], failed: [] }); });
  });
};

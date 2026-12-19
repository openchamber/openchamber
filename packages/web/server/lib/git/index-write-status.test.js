import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { expect, it } from 'vitest';
import { registerGitRoutes } from './routes.js';

const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim();

it.skipIf(process.platform === 'win32').each(['commit', 'revert'])(
  'GET status waits for an in-flight %s only when requested for its repository',
  async (operation) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-index-write-status-'));
    const directory = path.join(root, 'writing');
    const other = path.join(root, 'other');
    const file = 'dirty.txt';
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const waitEntered = Promise.withResolvers();
    const app = express();
    const waitingRequest = new AsyncLocalStorage();
    const waitObserver = createHook({
      init(_id, type) {
        if (type !== 'PROMISE' || !waitingRequest.getStore()) return;
        // The real write barrier creates a Promise.allSettled on entry.
        const stack = new Error().stack ?? '';
        if (stack.includes('Promise.allSettled') && stack.includes('/index-write-routes.')) {
          waitEntered.resolve();
        }
      },
    });
    app.use((req, _res, next) => {
      if (req.method === 'GET' && req.path === '/api/git/status'
        && req.query.directory === directory && req.query.afterIndexWrites === '1') {
        return waitingRequest.run(true, next);
      }
      next();
    });
    app.use(express.json());
    app.post('/fixture/hold-write', async (_req, res) => {
      started.resolve();
      await release.promise;
      res.sendStatus(204);
    });
    registerGitRoutes(app);
    const server = app.listen(0, '127.0.0.1');
    let write;
    let waitingRead;
    try {
      await once(server, 'listening');
      const endpoint = `http://127.0.0.1:${server.address().port}`;
      const barrier = path.join(root, 'hold-write.cjs');
      await fs.writeFile(barrier, `
        const http = require('node:http');
        const req = http.request(${JSON.stringify(`${endpoint}/fixture/hold-write`)}, { method: 'POST' }, (res) => {
          res.resume();
          res.once('end', () => {
            if (res.statusCode !== 204) process.exit(1);
            if (process.argv[2] === 'smudge') process.stdin.pipe(process.stdout);
          });
        });
        req.end();
      `);
      for (const repo of [directory, other]) {
        await fs.mkdir(repo);
        git(repo, 'init', '-b', 'main');
        git(repo, 'config', 'user.name', 'Status fixture');
        git(repo, 'config', 'user.email', 'status@example.invalid');
        await fs.writeFile(path.join(repo, file), 'original\n');
        if (repo === directory && operation === 'revert') {
          await fs.writeFile(path.join(repo, '.gitattributes'), `${file} filter=hold-write\n`);
        }
        git(repo, 'add', '.');
        git(repo, 'commit', '-m', 'Initial files');
        await fs.writeFile(path.join(repo, file), 'changed\n');
      }
      const hold = `${JSON.stringify(process.execPath)} ${JSON.stringify(barrier)}`;
      if (operation === 'commit') {
        const hooks = path.join(root, 'hooks');
        await fs.mkdir(hooks);
        git(directory, 'config', 'core.hooksPath', hooks);
        await fs.writeFile(path.join(hooks, 'pre-commit'), `#!/bin/sh\nexec ${hold}\n`, { mode: 0o755 });
      } else {
        git(directory, 'config', 'filter.hold-write.clean', 'cat');
        git(directory, 'config', 'filter.hold-write.smudge', `${hold} smudge`);
        git(directory, 'config', 'filter.hold-write.required', 'true');
      }

      const api = request(endpoint);
      const readStatus = (repo, afterIndexWrites = false) => api.get('/api/git/status')
        .query({ directory: repo, ...(afterIndexWrites && { afterIndexWrites: '1' }) }).timeout(5000).expect(200);
      const body = operation === 'commit' ? { message: 'Save changed file', addAll: true } : { path: file };
      write = api.post(`/api/git/${operation}`).query({ directory }).send(body).timeout(8000).then((response) => response);
      await Promise.race([
        started.promise,
        write.then((response) => { throw new Error(`Git write finished before reaching the barrier: ${response.status}`); }),
      ]);

      waitObserver.enable();
      let waitingReadSettled = false;
      waitingRead = readStatus(directory, true).then((response) => {
        waitingReadSettled = true;
        return response;
      });
      await Promise.race([
        waitEntered.promise,
        waitingRead.then(() => { throw new Error('GET returned without entering the index-write wait'); }),
      ]);
      const [ordinary, unrelated] = await Promise.all([readStatus(directory), readStatus(other, true)]);
      expect(ordinary.body).toMatchObject({ isClean: false, files: [{ path: file }] });
      expect(unrelated.body).toMatchObject({ isClean: false, files: [{ path: file }] });
      expect(waitingReadSettled).toBe(false);

      release.resolve();
      expect((await write).status).toBe(200);
      expect((await waitingRead).body).toMatchObject({ isClean: true, files: [] });
      expect(await fs.readFile(path.join(directory, file), 'utf8')).toBe(operation === 'revert' ? 'original\n' : 'changed\n');
    } finally {
      waitObserver.disable();
      waitingRequest.disable();
      release.resolve();
      await Promise.allSettled([write, waitingRead]);
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
import { AsyncLocalStorage, createHook } from 'node:async_hooks';

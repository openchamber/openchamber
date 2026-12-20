import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./docker-healthcheck.sh', import.meta.url));

async function startInstance(t, pid, containerInstanceId, port = 0) {
    const server = createServer((request, response) => {
        const isPublicInfoRequest = request.method === 'GET' && request.url === '/api/system/info'
            && !request.headers.authorization && !request.headers.cookie;
        if (!isPublicInfoRequest) {
            response.writeHead(401).end();
            return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ runtime: 'web', pid, containerInstanceId }));
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return server;
}

test('Docker checks only the server started by its entrypoint', { skip: process.platform === 'win32' }, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'oc-docker-health-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const target = join(directory, 'target');
    const check = () => run('sh', [script, target]);
    const pid = 123;
    const instanceId = 'original-listener';
    const intended = await startInstance(t, pid, instanceId);
    const port = intended.address().port;
    await startInstance(t, 456, 'other-listener');

    await assert.rejects(check(), { code: 1 });
    await writeFile(target, JSON.stringify({ address: '0.0.0.0', port, instanceId }));
    await check();
    await writeFile(target, JSON.stringify({ address: '127.0.0.2', port, instanceId }));
    await assert.rejects(check(), { code: 1 });

    const identity = JSON.stringify({ address: '127.0.0.1', port, instanceId });
    await writeFile(target, identity);
    await check();

    await new Promise((resolve, reject) => intended.close((error) => error ? reject(error) : resolve()));
    await assert.rejects(check(), { code: 1 });

    await startInstance(t, pid, 'replacement-listener', port);
    await assert.rejects(check(), { code: 1 });
    assert.equal(await readFile(target, 'utf8'), identity);
});

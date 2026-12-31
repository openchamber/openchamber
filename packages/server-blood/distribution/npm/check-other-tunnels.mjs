import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root, checkPolicy) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const ngrok = await load('ngrok-tunnel');
  const tail = await load('tailscale-tunnel');
  const { TunnelServiceError } = await load('tunnels/types');
  const urls = ['invalid', 'http://example.ngrok.app/', 'https://host.ts.net:444/root', 'https://login.example/f/approve',
    'https://invalid https://example.ts.net/', '{"url":"https://EXAMPLE.ngrok.app/"}', 'line\n  https://ngrok.test/path/'];
  const parsed = urls.map(value => [ngrok.extractNgrokPublicUrlFromText(value), tail.readTailscaleOutput(value)]);
  const target = tail.resolveTailscaleTarget({ platform: 'darwin', env: { PATH: '/bin' }, existsSync: () => true });
  assert.equal(target.env.TAILSCALE_BE_CLI, '1');
  const states = ['Stopped', 'Running', 'NeedsMachineAuth', 'other', null].map(state =>
    tail.checkTailscaleRunning({ target, spawnSyncImpl(command, args, options) {
      assert.deepEqual(args, ['status', '--json']);
      assert.equal(command, target.command);
      assert.equal(options.env, target.env);
      return { status: 0, stdout: JSON.stringify({ BackendState: state }), stderr: '' };
    } }));
  const diagnostics = [
    ['ERROR: first', 'ERROR: second', 'noise'],
    ['{"lvl":"crit","err":" older \\n error "}', '{"err":"new"}'],
    ['{"msg":"auth failed"}', '{"err":"context canceled"}'], ['{"err":"<nil>","msg":"ignored"}'], [],
  ].map(ngrok.summarizeNgrokOutput);
  const address = ngrok.ngrokPublicUrlFor([
    { proto: 'https', public_url: 'https://other.ngrok.test', config: { addr: 'localhost:9123' } },
    { proto: 'http', public_url: 'https://http.ngrok.test', config: { addr: 'localhost:123' } },
    { proto: 'https', public_url: 'https://own.ngrok.test', config: { addr: 'localhost:123' } },
  ], 123);
  assert.equal(address, 'https://own.ngrok.test');
  const start = async output => {
    let child;
    let exit;
    try {
      const handle = await tail.startTailscaleTunnel({
        port: 4321, httpsPort: 8443, target, mode: 'funnel', startupTimeoutMs: 3000,
        spawnImpl(command, args, options) {
          assert.equal(command, target.command);
          assert.deepEqual(args, ['funnel', '--https=8443', 'http://127.0.0.1:4321']);
          child = spawn(process.execPath, ['-e', 'process.stdout.write(process.argv[1]); setInterval(()=>{},1000)', output], options);
          exit = once(child, 'exit');
          return child;
        },
      });
      assert.equal(handle.getPublicUrl(), 'https://host.ts.net:444');
      handle.stop();
      assert.equal(handle.getPublicUrl(), null);
    } finally {
      if (child && !child.killed) child.kill();
      if (exit) await exit;
    }
  };
  await start(urls[2]);
  await assert.rejects(start(urls[3]), error => error instanceof TunnelServiceError && error.details.approvalUrl === urls[3]);
  await assert.rejects(start('Serve config denied'), /operator/);
  if (checkPolicy) {
    const previous = process.env.OPENCHAMBER_ENTERPRISE_MODE;
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    try {
      await assert.rejects(start(urls[2]), { code: 'enterprise_mode', statusCode: 403 });
      await assert.rejects(ngrok.startNgrokQuickTunnel({ port: 4321 }), { code: 'enterprise_mode', statusCode: 403 });
    } finally {
      if (previous === undefined) delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
      else process.env.OPENCHAMBER_ENTERPRISE_MODE = previous;
    }
  }
  return { parsed, states, diagnostics, address };
}
assert.deepEqual(await exercise(process.argv[3], true), await exercise(process.argv[2], false));
console.log('Tunnel diagnostics, port selection, real child streams, SIGINT, approval identity and enterprise refusal pass');

// Starts world.mjs for a stand: a certificate every server trusts, a hosts file that leads the
// public names to this machine and names the machine itself (git asks for it), and one address per server. Blood refuses private addresses for
// public hosts, so the addresses only look public: they live on lo and end with the stand.
import { spawn, spawnSync } from 'bun';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

export const hosts = ['api.anthropic.com', 'platform.claude.com', 'console.anthropic.com', 'chatgpt.com', 'auth.openai.com', 'api.openai.com', 'api.cline.bot', 'api2.cursor.sh', 'cursor.com', 'api.deepinfra.com',
  'api.deepseek.com', 'exe.dev', 'hyper.charm.land', 'api.z.ai', 'open.bigmodel.cn', 'api.kimi.com', 'api.kimi.ai', 'api.moonshot.ai', 'openrouter.ai', 'nano-gpt.com', 'api.github.com', 'github.com',
  'ghe.example.com', 'api.ghe.example.com', 'api.minimax.io', 'www.minimax.io', 'api.minimaxi.com', 'www.minimaxi.com', 'ollama.com', 'pass.wafer.ai', 'opencode.ai', 'console.opencode.ai', 'api.neuralwatt.com', 'portal.neuralwatt.com',
  'api.kilo.ai', 'app.kilo.ai', 'zenmux.ai', 'grok.com', 'auth.x.ai', 'accounts.x.ai', 'api.x.ai', 'management-api.x.ai', 'api.mistral.ai', 'console.mistral.ai', 'gateway.example.com', 'push.example.com', 'push2.example.com',
  'api.push.apple.com', 'api.sandbox.push.apple.com', 'api.openchamber.dev', 'api.ngrok.com', 'api.trycloudflare.com', 'relay.example.com', 'relay.openchamber.dev', 'registry.npmjs.org', 'models.dev', 'fcm.googleapis.com', 'oauth2.googleapis.com',
  'downloads.openchamber.dev', 'npm.example.com', 'proxy.example.com', 'huggingface.co', 'raw.githubusercontent.com', 'files.pythonhosted.org', 'speech.example.com', 'host.docker.internal',
  'else.example', 'tracker.example.com', 'forge.example.com', 'gitlab.com', 'gitlab.example.com', 'gitea.example.com', 'codeberg.org', 'forgejo.example.com', 'gerrit.example.com', 'linear.app', 'api.linear.app', 'uploads.linear.app'];

const run = (command: string[]) => {
  const { exitCode, stderr } = spawnSync(command);
  if (exitCode !== 0) throw new Error(`${command.join(' ')}: ${stderr.toString()}`);
};

export async function openWorld(count: number) {
  const dir = mkdtempSync(path.join(tmpdir(), 'parity-world-'));
  const file = (name: string) => path.join(dir, name);
  writeFileSync(file('leaf.cnf'), `basicConstraints=CA:FALSE\nsubjectAltName=${hosts.map((host) => `DNS:${host}`).join(',')}\nextendedKeyUsage=serverAuth\n`);
  run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30', '-subj', '/CN=parity stand-in', '-keyout', file('ca.key'), '-out', file('ca.pem')]);
  run(['openssl', 'req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=parity', '-keyout', file('leaf.key'), '-out', file('leaf.csr')]);
  run(['openssl', 'x509', '-req', '-in', file('leaf.csr'), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial', '-days', '30', '-extfile', file('leaf.cnf'), '-out', file('leaf.pem')]);
  writeFileSync(file('roots.pem'), `${readFileSync('/etc/ssl/certs/ca-certificates.crt', 'utf8')}\n${readFileSync(file('ca.pem'), 'utf8')}`);
  const addresses: string[] = [];
  // Inside a private network namespace this process is root already, and sudo cannot enter there.
  const ip = process.geteuid() === 0 ? ['ip'] : ['sudo', '-n', 'ip'];
  for (let i = 0; i < count; i += 1) {
    const address = `11.77.${process.pid % 250}.${(Math.floor(process.pid / 250) % 30) * 8 + i + 1}`;
    run([...ip, 'addr', 'add', `${address}/32`, 'dev', 'lo']);
    addresses.push(address);
    writeFileSync(file(`hosts-${i}`), `127.0.0.1 localhost elsewhere.example.com\n127.0.1.1 ${hostname()}\n${hosts.map((host) => `${address} ${host}`).join('\n')}\n`);
  }
  const child = spawn(['node', path.join(import.meta.dir, 'world.mjs'), file('leaf.key'), file('leaf.pem'), file('port'), ...addresses], { stdout: 'inherit', stderr: 'inherit' });
  for (let i = 0; !existsSync(file('port')) || readFileSync(file('port'), 'utf8') === ''; i += 1) {
    if (i > 100 || child.exitCode !== null) throw new Error('world.mjs did not start');
    await Bun.sleep(50);
  }
  const port = readFileSync(file('port'), 'utf8');
  return {
    ca: '/etc/ssl/certs/parity-ca.pem',
    authority: { certificate: file('ca.pem'), key: file('ca.key') },
    control: (number: number) => `http://127.0.0.1:${port}/${number}`,
    // Over /etc of the sandbox only. /etc itself is mounted read-only, so existing files are covered.
    binds: (number: number) => ['--tmpfs', '/etc/ssl/certs', '--ro-bind', file('roots.pem'), '/etc/ssl/certs/ca-certificates.crt', '--ro-bind', file('ca.pem'), '/etc/ssl/certs/parity-ca.pem',
      '--ro-bind', file(`hosts-${number}`), '/etc/hosts'],
    stop() {
      child.kill('SIGKILL');
      for (const address of addresses) spawnSync([...ip, 'addr', 'del', `${address}/32`, 'dev', 'lo']);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

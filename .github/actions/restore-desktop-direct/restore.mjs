import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBloodReleasePair } from '../../../scripts/blood-release-pair.mjs';

const { ARCH, GITHUB_ENV, SHA256, RUNNER_TEMP, UI_DIGEST } = process.env;
assert.ok(['darwin', 'win32'].includes(process.platform));
assert.ok(['x64', 'arm64'].includes(ARCH));
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const { version } = JSON.parse(readFileSync('packages/electron/package.json', 'utf8'));
assert.match(SHA256, /^[0-9a-f]{64}$/);
const work = join(RUNNER_TEMP, 'desktop-direct');
const input = join(work, 'input');
const checkMacCli = process.platform === 'darwin' && process.env.OC_MAC_CHECK_CLI === '1';
if (checkMacCli) {
  assert.equal(process.arch, ARCH, 'The release CLI must run on its target architecture');
  mkdirSync('/private/tmp/opencode', { recursive: true, mode: 0o700 });
}
const root = checkMacCli ? mkdtempSync('/private/tmp/opencode/oc-release-') : join(work, 'root');
for (const [name, value] of Object.entries({ source, version, sha256: SHA256 })) {
  assert.equal(readFileSync(join(input, name), 'utf8').trim(), value, name);
}
if (!checkMacCli) mkdirSync(root);
const archive = 'direct.tar.gz';
const hash = createHash('sha256');
for await (const chunk of createReadStream(join(input, archive))) hash.update(chunk);
assert.equal(hash.digest('hex'), SHA256);
// Relative paths also work with Windows tar, which can interpret C: as a remote host.
execFileSync('tar', ['-xzf', archive, '-C', checkMacCli ? root : '../root'], { cwd: input, stdio: 'inherit' });
if (UI_DIGEST !== undefined) assert.match(UI_DIGEST, /^[0-9a-f]{64}$/);
checkBloodReleasePair(root, UI_DIGEST);
assert.equal(readFileSync(join(root, 'libexec/version'), 'utf8').trim(), version);
if (process.platform === 'darwin') {
  const verifier = fileURLToPath(new URL('../../../packages/server-blood/distribution/macos/direct.mjs', import.meta.url));
  execFileSync(process.execPath, [verifier, 'verify'], {
    cwd: root, env: { ...process.env, OC_MAC_ARCH: ARCH }, stdio: 'inherit',
  });
}
appendFileSync(GITHUB_ENV, `OPENCHAMBER_DESKTOP_BLOOD_ROOT=${root}\nOPENCHAMBER_RUNTIME=blood\nOPENCHAMBER_TARGET_ARCH=${ARCH}\n`);

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import { checkWindowsTransport } from './check-windows-release.mjs';

const workflowPath = fileURLToPath(new URL('../.github/workflows/release.yml', import.meta.url));
const workflow = yaml.parse(fs.readFileSync(workflowPath, 'utf8'));
const canary = yaml.parse(fs.readFileSync(new URL('../.github/workflows/canary.yml', import.meta.url), 'utf8'));
const action = yaml.parse(fs.readFileSync(new URL('../.github/actions/pack-npm/action.yml', import.meta.url), 'utf8'));

test('manifests combine after partial build failures while publication stays strict', () => {
  assert.equal(
    workflow.jobs['combine-electron-manifests'].if,
    "${{ !cancelled() && github.event.inputs.dry_run != 'true' && needs.create-release.result == 'success' }}",
  );
  // Skipped jobs count as done; any failure still stops the release.
  assert.equal(workflow.jobs['finalize-release'].if, "${{ !cancelled() && !failure() && needs.create-release.result == 'success' && github.event.inputs.dry_run != 'true' }}");
});

const lifecycle = yaml.parse(fs.readFileSync(new URL('../.github/workflows/release-lifecycle.yml', import.meta.url), 'utf8'));
const selectCandidate = lifecycle.jobs.upgrade.steps.find(step => step.env?.ID).run;

test('a missing candidate cannot fall back to downloading every artifact or testing only a companion', t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'release-candidate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const select = overrides => spawnSync('bash', ['-e', '-c', selectCandidate], {
    env: {
      PATH: process.env.PATH, GITHUB_ENV: join(dir, 'env'), GITHUB_RUN_NUMBER: '42',
      ID: '12', SHA256: 'a'.repeat(64), STABLE: '2.11.2', CANDIDATE: '2.11.2', ...overrides,
    },
  });
  for (const invalid of [{ ID: '' }, { SHA256: '' }, { STABLE: '' }, { CANDIDATE: '' }, { CANDIDATE: '2.11.3' }]) {
    assert.notEqual(select(invalid).status, 0);
  }
  assert.equal(select({}).status, 0);
  assert.match(fs.readFileSync(join(dir, 'env'), 'utf8'), /^CANARY=(2\.11\.3-canary\.\d{8}\.42)\nCOMPANION=\1\n$/);
  fs.truncateSync(join(dir, 'env'));
  assert.equal(select({ CANDIDATE: '2.11.3-canary.20261230.7' }).status, 0);
  assert.equal(fs.readFileSync(join(dir, 'env'), 'utf8'), 'CANARY=2.11.3-canary.20261230.7\nCOMPANION=2.11.2\n');
});

for (const [channel, release, linux, publish] of [
  ['Stable', workflow, 'build-desktop-electron-linux', 'finalize-release'],
  ['Canary', canary, 'build-linux', 'publish'],
]) {
  test(`${channel} requires successful Nix and migration checks on the candidate commit before publication`, () => {
    const jobs = release.jobs;
    const stable = channel === 'Stable';
    const gate = jobs[stable ? 'create-release' : 'publish-npm'];
    assert.equal(jobs.nix.uses, './.github/workflows/nix-eval.yml');
    assert.equal(jobs.lifecycle.uses, './.github/workflows/release-lifecycle.yml');
    assert.equal(jobs['shared-web'].with.linux_release, true);
    assert.equal(jobs.lifecycle.with.artifact_id, '${{ needs.shared-web.outputs.linux_id }}');
    assert.equal(jobs.lifecycle.with.sha256, '${{ needs.shared-web.outputs.linux_sha256 }}');
    for (const id of ['nix', 'lifecycle']) {
      assert.equal(jobs[id].with.ref, jobs['shared-web'].with.ref);
      assert.ok(gate.needs.includes(id));
      assert.equal(jobs[id]['continue-on-error'], undefined);
      if (stable) assert.equal(gate.if, undefined);
      else assert.ok(gate.if.includes(`needs.${id}.result == 'success' &&`));
    }
    if (stable) {
      assert.equal(jobs.lifecycle.with.candidate, jobs.lifecycle.with.stable);
      for (const id of ['publish-npm', publish, 'combine-electron-manifests']) {
        assert.ok(jobs[id].needs.includes('create-release'));
      }
    } else {
      assert.equal(jobs.lifecycle.with.candidate, jobs['shared-web'].with.app_version);
      assert.ok(jobs['build-ios'].needs.includes('publish-npm'));
    }
  });

  test(`${channel} cannot publish with missing native builds or bypass the installed package check`, () => {
    const jobs = release.jobs;
    assert.equal(jobs['shared-web'].with.runtime, 'blood');
    assert.equal(jobs['desktop-direct'].with.release_checks, true);
    const npm = jobs['publish-npm'];
    for (const producer of ['shared-web', 'desktop-direct', linux]) assert.ok(npm.needs.includes(producer));
    assert.ok(jobs[publish].needs.includes('publish-npm'));
    const gate = npm.steps.findIndex(step => step.uses === './.github/actions/pack-npm');
    assert.ok(gate >= 0);
    assert.equal(npm.steps[gate].if, undefined);
    assert.deepEqual(Object.keys(npm.steps[gate].with).sort(), Object.keys(action.inputs).sort());
    const writers = npm.steps.filter(step => step.env?.NPM_CONFIG_TOKEN);
    assert.equal(writers.length, 3);
    for (const step of writers) {
      assert.ok(npm.steps.indexOf(step) > gate);
      assert.match(step.if, /!inputs\.dry_run|inputs\.dry_run != 'true'/);
    }
    if (channel === 'Stable') {
      for (const job of [npm, jobs[publish]]) assert.ok(job.needs.includes('build-container-image'));
    } else {
      for (const job of ['build-android', 'build-ios', publish]) assert.match(jobs[job].if, /!inputs\.dry_run/);
    }
  });
}

test('npm rejects missing or reused producer receipts before downloading archives', {
  skip: process.platform === 'win32' || spawnSync('jq', ['--version']).status !== 0,
}, t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'release-receipts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'output');
  const digest = 'a'.repeat(64);
  const receipts = { darwin_x64: `3:${digest}`, darwin_arm64: `4:${digest}`, win32_x64: `5:${digest}`, win32_arm64: `6:${digest}` };
  const validate = (overrides = {}, env = {}) => spawnSync('bash', ['-eo', 'pipefail', '-c', action.runs.steps[0].run], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH, GITHUB_OUTPUT: output, RUNTIME: 'blood',
      X64: '1', ARM64: '2', X64_SHA: digest, ARM64_SHA: digest,
      RECEIPTS: JSON.stringify({ ...receipts, ...overrides }), ...env,
    },
  });
  const valid = validate();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(fs.readFileSync(output, 'utf8').trim(), 'ids=3,4,5,6');
  for (const replacement of [undefined, `2:${digest}`, `3:${digest}`, '6:bad']) {
    assert.notEqual(validate({ win32_arm64: replacement }).status, 0);
  }
  for (const override of [{ ARM64: '1' }, { X64_SHA: '' }, { RUNTIME: 'web' }]) {
    assert.notEqual(validate({}, override).status, 0);
  }
});

test('Windows release requires the linked server to use the native transport for all three operations', () => {
  const symbols = [
    'ocpush_move_reserve', 'ocpush_move_drop', 'ocpush_move_writer', 'ocpush_move_leave',
    'oc_rpc_open_skill', 'ocfetch_models', 'ocfetch_models_state', 'ocfetch_models_read', 'ocfetch_models_stop',
  ];
  const block = (name, names) => [
    'Import {', `  Name: ${name}`, ...names.map((symbol, i) => `  Symbol: ${symbol} (${i})`), '}',
  ].join('\r\n');
  const imports = names => block('ocgittransport.dll', names);
  checkWindowsTransport(imports(symbols));
  assert.throws(() => checkWindowsTransport(block('unrelated.dll', symbols)), /session moves.*skill repositories.*model catalog/);
  for (const [missing, diagnostic] of [
    ['ocpush_move_reserve', /session moves/], ['oc_rpc_open_skill', /skill repositories/], ['ocfetch_models_read', /model catalog/],
  ]) {
    assert.throws(() => checkWindowsTransport(imports(symbols.filter(symbol => symbol !== missing))), diagnostic);
  }
});

test('Windows SDK selection preserves frozen x64 and requires pins for raw inputs', {
  skip: process.platform !== 'linux' || process.arch !== 'x64' || spawnSync('jq', ['--version']).status !== 0,
}, t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'release-sdk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const archive = execFileSync('tar', ['-czf', '-', '--files-from', '/dev/null']);
  const sha256 = createHash('sha256').update(archive).digest('hex');
  fs.writeFileSync(join(dir, 'kit'), archive);
  fs.writeFileSync(join(dir, 'curl'), `#!/bin/bash
while [[ "$1" != -o ]]; do shift || exit 1; done
cp "$FIXTURE" "$2"
`, { mode: 0o700 });
  const select = (target, checks) => {
    const root = fs.mkdtempSync(join(dir, 'input-'));
    const output = join(root, 'env');
    const pin = { url: 'https://sdk.invalid/archive', sha256, core_sha256: sha256, checks_sha256: checks };
    const script = fileURLToPath(new URL('../.github/actions/build-desktop-direct/sdk.sh', import.meta.url));
    const run = spawnSync('bash', [script], { env: {
      PATH: `${dir}:${process.env.PATH}`, FIXTURE: join(dir, 'kit'), RUNNER_TEMP: root,
      GITHUB_ENV: output, GITHUB_PATH: join(root, 'path'), TARGET: target,
      SDK_PINS: JSON.stringify({ [target]: pin }),
    } });
    if (run.status !== 0) return null;
    return fs.readFileSync(output, 'utf8');
  };
  assert.equal(select('win32-x64'), `CORE_SHA256=${sha256}\n`);
  assert.equal(select('win32-arm64'), null);
  for (const arch of ['x64', 'arm64']) {
    assert.equal(select(`win32-${arch}`, 'invalid'), null);
    assert.equal(select(`win32-${arch}`, sha256), `OC_WINDOWS_${arch.toUpperCase()}_KIT_SHA256=${sha256}\nCORE_SHA256=${sha256}\n`);
  }
});

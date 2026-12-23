import assert from 'node:assert/strict';
import test from 'node:test';
import { localMacSigningArgs } from './local-mac-signing.mjs';

test('local builds select only Apple Development, even when a release key comes first', () => {
  const release = `  1) ${'A'.repeat(40)} "Developer ID Application: Example"`;
  const development = 'B'.repeat(40);
  const keys = `${release}\n  2) ${development} "Apple Development: Example"`;
  const local = ['-c.mac.notarize=false', '-c.mac.timestamp=none'];
  assert.deepEqual(localMacSigningArgs({}, [], () => keys), [`-c.mac.identity=${development}`, ...local]);
  for (const output of [release, '0 valid identities found', '']) {
    assert.deepEqual(localMacSigningArgs({}, [], () => output), ['-c.mac.identity=-', ...local]);
  }
});

test('CI and explicit signing settings bypass local key selection', () => {
  const unexpected = () => assert.fail('unexpected keychain lookup');
  for (const env of [{ CI: 'true' }, { CSC_LINK: 'file' }, { CSC_NAME: 'name' }, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' }]) {
    assert.deepEqual(localMacSigningArgs(env, [], unexpected), []);
  }
  assert.deepEqual(localMacSigningArgs({}, ['-c.mac.identity=-'], unexpected), []);
  assert.deepEqual(localMacSigningArgs({}, ['--config.mac.timestamp=https://example.org'], () => ''),
    ['-c.mac.identity=-', '-c.mac.notarize=false']);
});

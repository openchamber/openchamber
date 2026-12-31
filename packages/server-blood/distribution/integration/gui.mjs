import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

const [archive, editor, electron] = process.argv.slice(2);
const root = process.env.OC_TEST_ROOT;
assert.ok(root && root.startsWith('/tmp/opencode/oc-test-'));
const args = [
  '--die-with-parent', '--unshare-net', '--unshare-pid', '--unshare-ipc',
  '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc',
  '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
  '--ro-bind', '/dev/null', '/usr/bin/git', '--tmpfs', '/usr/lib/git-core',
  '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--dir', '/tmp/opencode',
  '--bind', root, root, '--setenv', 'TMPDIR', '/tmp', '--setenv', 'PATH', '/usr/bin:/bin',
  '--ro-bind', import.meta.dirname, '/fixture', '--chdir', root,
];
if (editor) args.push('--ro-bind', realpathSync(editor), '/editor', '--ro-bind', realpathSync(archive), '/openchamber.vsix');
if (electron) {
  args.push('--ro-bind', realpathSync(electron), '/desktop', '--bind', root, '/private');
}
assert.ok(editor || electron);
execFileSync('/usr/bin/bwrap', [...args, '--', '/usr/bin/xvfb-run', '-a', '/usr/bin/node', '/fixture/window.mjs'],
  { stdio: 'inherit', timeout: 240000 });

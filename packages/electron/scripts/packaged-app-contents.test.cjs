const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readAsarFiles, findPackagedAppContentProblems, notifierPath } = require('./packaged-app-contents.cjs');
const { verifyBinding } = require('../../web/server/lib/terminal/conpty/loader.cjs');

const web = 'node_modules/@openchamber/web';
const helpers = [
  `${web}/build/server/lib/git/credential-helper.js`,
  `${web}/build/server/lib/git/credential-helper-runtime.js`,
  `${web}/build/server/lib/git/ssh-wrapper.js`,
  `${web}/build/server/lib/git/ssh-wrapper-runtime.js`,
  `${web}/build/server/lib/git/repository-credential-helper.js`,
  `${web}/build/server/lib/git/repository-credential-helper-runtime.js`,
  `${web}/build/server/built-in-extensions/registry.json`,
  'node_modules/piper-phonemize-node/espeak-ng-data/phontab',
];

const completeApp = (target = { platform: process.platform, arch: process.arch }) => [
  ...['dist-bundle/entry.mjs', 'dist-bundle/main.mjs', 'dist-bundle/early-startup.mjs', 'dist-bundle/linux-window-blur-start.mjs', 'dist-bundle/service.mjs', 'dist-bundle/agent.mjs', 'dist-bundle/server-build.json', 'preload.cjs', 'browser-panel-preload.cjs', 'package.json'],
  `${web}/package.json`,
  `${web}/build/server/index.js`,
  `${web}/build/server/index.js.map`,
  `${web}/build/bin/cli.js`,
].map((filePath) => ({ path: filePath, unpacked: false }))
  .concat(helpers.map((filePath) => ({ path: filePath, unpacked: true })))
  .concat(speechAddons(target).map((filePath) => ({ path: filePath, unpacked: true })))
  .concat(target.platform === 'win32' ? [
    { path: `node_modules/7zip-bin/win/${target.arch}/7za.exe`, unpacked: true },
    { path: `${web}/build/server/lib/terminal/conpty/win32-${target.arch}/conpty.node`, unpacked: true },
  ] : []);

const speechAddons = ({ platform = process.platform, arch = process.arch } = {}) => {
  const os = platform === 'win32' ? 'win' : platform;
  return [`node_modules/sherpa-onnx-${os}-${arch}/sherpa-onnx.node`, `node_modules/piper-phonemize-${os}-${arch}/piper-phonemize.node`];
};

const writeAsar = (directory, header) => {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(json.length + 8, 4);
  prefix.writeUInt32LE(json.length + 4, 8);
  prefix.writeUInt32LE(json.length, 12);
  const asarPath = path.join(directory, 'app.asar');
  fs.writeFileSync(asarPath, Buffer.concat([prefix, json]));
  return asarPath;
};

test('a complete app has no problems', () => {
  assert.deepEqual(findPackagedAppContentProblems(completeApp()), []);
});

test('Windows packages require the patched ConPTY binding and reject stock copies', () => {
  const target = { platform: 'win32', arch: 'arm64' };
  const stock = 'node_modules/node-pty/prebuilds/win32-arm64/conpty.node';
  const files = completeApp(target).filter(file => !file.path.endsWith('/conpty.node'));
  assert.deepEqual(findPackagedAppContentProblems([...files, { path: stock, unpacked: true }], target), [
    `Unexpected ConPTY binding: ${stock}`,
    `${web}/build/server/lib/terminal/conpty/win32-arm64/conpty.node is missing`,
  ]);
});

test('ConPTY rejects stock binaries, swapped architectures and other node-pty versions', async () => {
  const { readPeArchitecture } = await import('./windows-executable.mjs');
  const version = require('../../web/package.json').dependencies['node-pty'];
  for (const arch of ['x64', 'arm64']) {
    const file = path.resolve(__dirname, `../../web/server/lib/terminal/conpty/win32-${arch}/conpty.node`);
    assert.equal(readPeArchitecture(file), arch);
    verifyBinding(file, arch, version);
    assert.throws(() => verifyBinding(file, arch === 'x64' ? 'arm64' : 'x64', version), /Invalid/);
    assert.throws(() => verifyBinding(file, arch, '1.2.0-beta.18'), /Unsupported/);
    const stock = require.resolve(`node-pty/prebuilds/win32-${arch}/conpty.node`, { paths: [path.resolve(__dirname, '../../web')] });
    assert.throws(() => verifyBinding(stock, arch, version), /Invalid/);
  }
});

test('Windows packages require an unpacked decoder for the target architecture', () => {
  for (const arch of ['x64', 'arm64']) {
    const target = { platform: 'win32', arch };
    const decoder = `node_modules/7zip-bin/win/${arch}/7za.exe`;
    const files = completeApp(target).filter((file) => !file.path.startsWith('node_modules/7zip-bin/'));
    assert.deepEqual(findPackagedAppContentProblems(files, target), [`${decoder} is missing`]);
    assert.deepEqual(findPackagedAppContentProblems([...files, { path: decoder, unpacked: false }], target), [`${decoder} must be unpacked from the asar`]);
    assert.deepEqual(findPackagedAppContentProblems([...files, { path: decoder, unpacked: true }], target), []);
  }
});

test('Windows arm64 packages require the arm64 speech addons and reject the build host\'s', () => {
  const target = { platform: 'win32', arch: 'arm64' };
  const [sherpa, piper] = speechAddons(target);
  const withoutAddons = completeApp(target).filter((file) => file.path !== sherpa && file.path !== piper);
  assert.deepEqual(findPackagedAppContentProblems(withoutAddons, target), [`${sherpa} is missing`, `${piper} is missing`]);
  const hostAddons = speechAddons({ platform: 'win32', arch: 'x64' }).map((filePath) => ({ path: filePath, unpacked: true }));
  assert.deepEqual(findPackagedAppContentProblems([...completeApp(target), ...hostAddons], target), [
    'sherpa-onnx-win-x64 must not be packaged; the speech worker loads only the target\'s addons',
    'piper-phonemize-win-x64 must not be packaged; the speech worker loads only the target\'s addons',
  ]);
});

test('packaging keeps only the target Windows decoder and no decoders on macOS or Linux', () => {
  const builderPaths = [require.resolve('electron-builder')];
  const { getNodeModuleFileMatcher } = require(require.resolve('app-builder-lib/out/fileMatcher.js', { paths: builderPaths }));
  const { expandMacro } = require(require.resolve('app-builder-lib/out/util/macroExpander.js', { paths: builderPaths }));
  const { build } = require('../package.json');
  const appDir = path.resolve(__dirname, '..');
  for (const targetOs of ['win', 'mac', 'linux']) {
    for (const arch of ['x64', 'arm64']) {
      const matcher = getNodeModuleFileMatcher(appDir, appDir, (pattern) => (
        expandMacro(pattern, arch, {}, { os: targetOs })
      ), build[targetOs], { config: build, debugLogger: { isEnabled: false } });
      const filter = matcher.createFilter();
      for (const decoderOs of ['win', 'mac', 'linux']) {
        for (const decoderArch of ['ia32', 'x64', 'arm64']) {
          const decoder = `node_modules/7zip-bin/${decoderOs}/${decoderArch}/7za${decoderOs === 'win' ? '.exe' : ''}`;
          assert.equal(filter(path.join(appDir, decoder), { isDirectory: () => false }),
            targetOs === 'win' && decoderOs === 'win' && arch === decoderArch,
            `${targetOs}/${arch}: ${decoder}`);
        }
      }
      assert.equal(filter(path.join(appDir, 'node_modules/7zip-bin/index.js'), { isDirectory: () => false }), true);
      for (const speechOs of ['win', 'darwin', 'linux']) {
        for (const speechArch of ['ia32', 'x64', 'arm64']) {
          for (const addon of [`sherpa-onnx-${speechOs}-${speechArch}/sherpa-onnx.node`, `piper-phonemize-${speechOs}-${speechArch}/piper-phonemize.node`]) {
            assert.equal(filter(path.join(appDir, 'node_modules', addon), { isDirectory: () => false }), speechArch === arch, `${targetOs}/${arch}: ${addon}`);
          }
        }
      }
      assert.equal(filter(path.join(appDir, 'node_modules/sherpa-onnx-node/addon.js'), { isDirectory: () => false }), true);
      assert.equal(filter(path.join(appDir, 'node_modules/piper-phonemize-node/addon.js'), { isDirectory: () => false }), true);
      for (const [file, included] of [
        [`${web}/build/server/index.js`, true],
        [`${web}/build/server/index.js.map`, true],
        [`${web}/build/server/index.d.ts`, false],
        [`${web}/server/index.js`, false],
        [`${web}/bin/cli.js`, false],
        ['node_modules/luxon/build/node/luxon.js.map', false],
        ['node_modules/@openchamber/sdk/dist/index.js.map', false],
      ]) {
        assert.equal(filter(path.join(appDir, file), { isDirectory: () => false }), included, file);
      }
    }
  }
});

test('the web build output inside the archive is rejected', () => {
  const files = [...completeApp(), { path: `${web}/dist/assets/index.js`, unpacked: false }];
  assert.deepEqual(findPackagedAppContentProblems(files), [`${web}/dist must not be packaged (1 files found)`]);
});

test('ripgrep platform packages inside the archive are rejected', () => {
  const files = [...completeApp(), { path: 'node_modules/@vscode/ripgrep-darwin-arm64/bin/rg', unpacked: false }];
  assert.deepEqual(findPackagedAppContentProblems(files), [
    '@vscode/ripgrep platform packages must not be packaged (1 files found); the binary ships in Resources/ripgrep',
  ]);
  assert.deepEqual(findPackagedAppContentProblems([...completeApp(), { path: 'node_modules/@vscode/ripgrep/lib/index.js', unpacked: false }]), []);
});

test('files copied from outside the allowlist are rejected', () => {
  const files = [...completeApp(), ...['main.mjs', '.cache/opencode-server/serve.mjs'].map((filePath) => ({ path: filePath, unpacked: false }))];
  assert.deepEqual(findPackagedAppContentProblems(files), ['2 unexpected files outside node_modules (main.mjs, .cache/opencode-server/serve.mjs)']);
});

test('a missing server entry or a packed git helper is reported', () => {
  const files = completeApp()
    .filter((file) => file.path !== `${web}/build/server/index.js`)
    .map((file) => (file.path === helpers[0] ? { ...file, unpacked: false } : file));
  assert.deepEqual(findPackagedAppContentProblems(files), [
    `${web}/build/server/index.js is missing`,
    `${helpers[0]} must be unpacked from the asar`,
  ]);
});

test('reads nested files and the unpacked flag from an asar header', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-asar-'));
  try {
    const asarPath = writeAsar(directory, {
      files: {
        'preload.cjs': { size: 1, offset: '0' },
        node_modules: { files: { pkg: { files: { 'index.js': { size: 1, unpacked: true } } } } },
      },
    });
    assert.deepEqual(readAsarFiles(asarPath), [
      { path: 'preload.cjs', unpacked: false },
      { path: 'node_modules/pkg/index.js', unpacked: true },
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the notifier is required where each platform packages it', () => {
  assert.equal(notifierPath('/A.app/Contents/Resources', { platform: 'darwin' }), path.join('/A.app/Contents/Helpers/OpenChamber Notifications.app/Contents/MacOS/OpenChamber Notifications'));
  assert.equal(notifierPath('/app/resources', { platform: 'win32' }), path.join('/app/resources/notifier/openchamber-notifier.exe'));
  assert.equal(notifierPath('/app/resources', { platform: 'linux' }), path.join('/app/resources/notifier/openchamber-notifier'));
});

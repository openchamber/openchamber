const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { stageSpeechNativePackages } = require('./speech-native-packages.cjs');

const writeJson = (filePath, value) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value));
};

// A bun isolated store: each wrapper sits in its own node_modules with the
// build host's platform package beside it.
const isolatedStore = (root) => {
  const wrappers = {};
  for (const [wrapper, prefix, version] of [['sherpa-onnx-node', 'sherpa-onnx', '2.0.3'], ['piper-phonemize-node', 'piper-phonemize', '1.6.1']]) {
    const modules = path.join(root, '.bun', `${wrapper}@${version}`, 'node_modules');
    wrappers[wrapper] = path.join(modules, wrapper);
    writeJson(path.join(wrappers[wrapper], 'package.json'), {
      name: wrapper,
      version,
      optionalDependencies: { [`${prefix}-win-x64`]: version, [`${prefix}-win-arm64`]: version },
    });
    writeJson(path.join(modules, `${prefix}-win-x64`, 'package.json'), { name: `${prefix}-win-x64`, version });
  }
  return wrappers;
};

test('a cross-arch build stages the target addon where the wrapper resolves it, once', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-speech-stage-'));
  try {
    const wrappers = isolatedStore(root);
    const fetched = [];
    const fetchArchive = async ({ name, version, archivePath }) => {
      fetched.push(name);
      const source = path.join(root, 'registry', name);
      writeJson(path.join(source, 'package', 'package.json'), { name, version });
      fs.writeFileSync(path.join(source, 'package', `${name.split('-win-')[0]}.node`), 'addon');
      fs.mkdirSync(path.dirname(archivePath), { recursive: true });
      const result = spawnSync('tar', ['-czf', path.relative(source, archivePath), 'package'], { cwd: source });
      assert.equal(result.status, 0);
    };
    const options = { resolveWrapper: (wrapper) => wrappers[wrapper], cacheRoot: path.join(root, 'cache'), fetchArchive, log: () => {} };

    await stageSpeechNativePackages({ platform: 'win32', arch: 'arm64' }, options);
    const sherpa = createRequire(path.join(wrappers['sherpa-onnx-node'], 'package.json'));
    assert.equal(fs.readFileSync(path.join(path.dirname(sherpa.resolve('sherpa-onnx-win-arm64/package.json')), 'sherpa-onnx.node'), 'utf8'), 'addon');
    const piper = createRequire(path.join(wrappers['piper-phonemize-node'], 'package.json'));
    assert.ok(fs.existsSync(path.join(path.dirname(piper.resolve('piper-phonemize-win-arm64/package.json')), 'piper-phonemize.node')));
    assert.deepEqual(fetched, ['sherpa-onnx-win-arm64', 'piper-phonemize-win-arm64']);

    await stageSpeechNativePackages({ platform: 'win32', arch: 'arm64' }, options);
    await stageSpeechNativePackages({ platform: 'win32', arch: 'x64' }, options);
    assert.equal(fetched.length, 2);

    await assert.rejects(
      stageSpeechNativePackages({ platform: 'win32', arch: 'ia32' }, options),
      /sherpa-onnx-node@2\.0\.3 publishes no sherpa-onnx-win-ia32/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

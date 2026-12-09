const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { fetchLockedArchive, extractArchive } = require('./locked-npm-archive.cjs');

const ELECTRON_ROOT = path.resolve(__dirname, '..');

const SPEECH_NATIVE_PACKAGES = [
  { wrapper: 'sherpa-onnx-node', prefix: 'sherpa-onnx', addon: 'sherpa-onnx.node' },
  { wrapper: 'piper-phonemize-node', prefix: 'piper-phonemize', addon: 'piper-phonemize.node' },
];

const speechPlatformPackage = (prefix, { platform, arch }) => (
  `${prefix}-${platform === 'win32' ? 'win' : platform}-${arch}`
);

const speechAddonPaths = (target) => SPEECH_NATIVE_PACKAGES.map(({ prefix, addon }) => (
  `node_modules/${speechPlatformPackage(prefix, target)}/${addon}`
));

const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const resolveWrapperDir = (wrapper) => {
  const electronRequire = createRequire(path.join(ELECTRON_ROOT, 'package.json'));
  const webRequire = createRequire(electronRequire.resolve('@openchamber/web/package.json'));
  return fs.realpathSync(path.dirname(webRequire.resolve(`${wrapper}/package.json`)));
};

const installedVersion = (wrapperDir, name) => {
  try {
    return readJson(createRequire(path.join(wrapperDir, 'package.json')).resolve(`${name}/package.json`)).version;
  } catch {
    return null;
  }
};

const stageSpeechNativePackages = async (target, {
  resolveWrapper = resolveWrapperDir,
  cacheRoot = path.join(ELECTRON_ROOT, '.cache', 'speech-native'),
  fetchArchive = fetchLockedArchive,
  log = console.log,
} = {}) => {
  for (const { wrapper, prefix } of SPEECH_NATIVE_PACKAGES) {
    const wrapperDir = resolveWrapper(wrapper);
    const manifest = readJson(path.join(wrapperDir, 'package.json'));
    const name = speechPlatformPackage(prefix, target);
    const version = manifest.optionalDependencies?.[name];
    if (!version) {
      throw new Error(`${wrapper}@${manifest.version} publishes no ${name}; local speech cannot ship for ${target.platform}-${target.arch}`);
    }
    if (installedVersion(wrapperDir, name) === version) continue;

    const archivePath = path.join(cacheRoot, `${name}-${version}.tgz`);
    await fetchArchive({ name, version, archivePath });
    const extractDir = path.join(cacheRoot, `${name}-${version}`);
    extractArchive(archivePath, extractDir);
    const destination = path.join(path.dirname(wrapperDir), name);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.cpSync(path.join(extractDir, 'package'), destination, { recursive: true });
    log(`[electron] staged ${name}@${version} for ${wrapper}: ${destination}`);
  }
};

module.exports = { SPEECH_NATIVE_PACKAGES, speechPlatformPackage, speechAddonPaths, stageSpeechNativePackages };

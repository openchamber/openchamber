const fs = require('node:fs');
const path = require('node:path');
const { speechAddonPaths, speechPlatformPackage, SPEECH_NATIVE_PACKAGES } = require('./speech-native-packages.cjs');

const WEB_PACKAGE = 'node_modules/@openchamber/web';
const conptyPath = arch => `${WEB_PACKAGE}/build/server/lib/terminal/conpty/win32-${arch}/conpty.node`;

const FORBIDDEN_DIRECTORIES = [`${WEB_PACKAGE}/dist`, `${WEB_PACKAGE}/server`, `${WEB_PACKAGE}/bin`];

const APP_FILES = [
  'dist-bundle/entry.mjs',
  'dist-bundle/main.mjs',
  'dist-bundle/early-startup.mjs',
  'dist-bundle/linux-window-blur-start.mjs',
  'dist-bundle/service.mjs',
  'dist-bundle/agent.mjs',
  'dist-bundle/server-build.json',
  'preload.cjs',
  'browser-panel-preload.cjs',
  'package.json',
];

const REQUIRED_FILES = [
  ...APP_FILES,
  `${WEB_PACKAGE}/package.json`,
  `${WEB_PACKAGE}/build/server/index.js`,
  `${WEB_PACKAGE}/build/server/index.js.map`,
  `${WEB_PACKAGE}/build/bin/cli.js`,
  `${WEB_PACKAGE}/build/server/built-in-extensions/registry.json`,
];

const RIPGREP_PLATFORM_PACKAGE = /(?:^|\/)node_modules\/@vscode\/ripgrep-[^/]+\//;
const RIPGREP_BINARY = process.platform === 'win32' ? 'rg.exe' : 'rg';

const REQUIRED_UNPACKED_FILES = [
  `${WEB_PACKAGE}/build/server/lib/git/credential-helper.js`,
  `${WEB_PACKAGE}/build/server/lib/git/credential-helper-runtime.js`,
  `${WEB_PACKAGE}/build/server/lib/git/ssh-wrapper.js`,
  `${WEB_PACKAGE}/build/server/lib/git/ssh-wrapper-runtime.js`,
  `${WEB_PACKAGE}/build/server/lib/git/repository-credential-helper.js`,
  `${WEB_PACKAGE}/build/server/lib/git/repository-credential-helper-runtime.js`,
  `${WEB_PACKAGE}/build/server/built-in-extensions/registry.json`,
  'node_modules/piper-phonemize-node/espeak-ng-data/phontab',
];

const SPEECH_PLATFORM_PACKAGE = /(?:^|\/)node_modules\/((?:sherpa-onnx|piper-phonemize)-(?:darwin|linux|win)-[^/]+)\//;

const packageTarget = ({ platform = process.platform, arch = process.arch } = {}) => ({ platform, arch });

const requiredUnpackedFiles = (target) => {
  const { platform, arch } = packageTarget(target);
  return [
    ...REQUIRED_UNPACKED_FILES,
    ...speechAddonPaths({ platform, arch }),
    ...(platform === 'win32' ? [`node_modules/7zip-bin/win/${arch}/7za.exe`, conptyPath(arch)] : []),
  ];
};

const readAsarFiles = (asarPath) => {
  const descriptor = fs.openSync(asarPath, 'r');
  try {
    const prefix = Buffer.alloc(16);
    fs.readSync(descriptor, prefix, 0, prefix.length, 0);
    const headerLength = prefix.readUInt32LE(12);
    const header = Buffer.alloc(headerLength);
    fs.readSync(descriptor, header, 0, headerLength, 16);
    const files = [];
    const visit = (node, prefixPath) => {
      for (const [name, entry] of Object.entries(node.files)) {
        const entryPath = prefixPath ? `${prefixPath}/${name}` : name;
        if (entry.files) {
          visit(entry, entryPath);
        } else {
          files.push({ path: entryPath, unpacked: entry.unpacked === true });
        }
      }
    };
    visit(JSON.parse(header.toString('utf8')), '');
    return files;
  } finally {
    fs.closeSync(descriptor);
  }
};

const findPackagedAppContentProblems = (files, target) => {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const problems = [];
  const { platform, arch } = packageTarget(target);
  for (const file of files) {
    if (file.path.endsWith('/conpty.node') && (platform !== 'win32' || file.path !== conptyPath(arch))) {
      problems.push(`Unexpected ConPTY binding: ${file.path}`);
    }
  }
  const strayAppFiles = files.filter((file) => !file.path.startsWith('node_modules/') && !APP_FILES.includes(file.path));
  if (strayAppFiles.length > 0) {
    const examples = strayAppFiles.slice(0, 5).map((file) => file.path).join(', ');
    problems.push(`${strayAppFiles.length} unexpected files outside node_modules (${examples})`);
  }
  for (const directory of FORBIDDEN_DIRECTORIES) {
    const count = files.filter((file) => file.path.startsWith(`${directory}/`)).length;
    if (count > 0) problems.push(`${directory} must not be packaged (${count} files found)`);
  }
  const platformPackageFiles = files.filter((file) => RIPGREP_PLATFORM_PACKAGE.test(file.path)).length;
  if (platformPackageFiles > 0) {
    problems.push(`@vscode/ripgrep platform packages must not be packaged (${platformPackageFiles} files found); the binary ships in Resources/ripgrep`);
  }
  const targetSpeechPackages = new Set(SPEECH_NATIVE_PACKAGES.map(({ prefix }) => speechPlatformPackage(prefix, packageTarget(target))));
  const foreignSpeechPackages = new Set(files
    .map((file) => SPEECH_PLATFORM_PACKAGE.exec(file.path)?.[1])
    .filter((name) => name && !targetSpeechPackages.has(name)));
  for (const name of foreignSpeechPackages) {
    problems.push(`${name} must not be packaged; the speech worker loads only the target's addons`);
  }
  for (const required of REQUIRED_FILES) {
    if (!byPath.has(required)) problems.push(`${required} is missing`);
  }
  for (const required of requiredUnpackedFiles(target)) {
    const file = byPath.get(required);
    if (!file) problems.push(`${required} is missing`);
    else if (!file.unpacked) problems.push(`${required} must be unpacked from the asar`);
  }
  return problems;
};

const notifierPath = (resourcesPath, { platform = process.platform } = {}) => {
  if (platform === 'darwin') return path.join(resourcesPath, '..', 'Helpers', 'OpenChamber Notifications.app', 'Contents', 'MacOS', 'OpenChamber Notifications');
  return path.join(resourcesPath, 'notifier', platform === 'win32' ? 'openchamber-notifier.exe' : 'openchamber-notifier');
};

const verifyPackagedAppContents = (resourcesPath, target, readBinaryArchitecture) => {
  const asarPath = path.join(resourcesPath, 'app.asar');
  const problems = findPackagedAppContentProblems(readAsarFiles(asarPath), target);
  for (const required of requiredUnpackedFiles(target)) {
    if (!fs.existsSync(path.join(`${asarPath}.unpacked`, required))) {
      problems.push(`${required} is missing from app.asar.unpacked`);
    }
  }
  const { platform, arch } = packageTarget(target);
  const addons = speechAddonPaths({ platform, arch });
  if (platform === 'win32') addons.push(conptyPath(arch));
  for (const addon of addons) {
    const addonPath = path.join(`${asarPath}.unpacked`, addon);
    if (!fs.existsSync(addonPath)) continue;
    const actual = readBinaryArchitecture(addonPath, platform);
    if (actual !== arch) problems.push(`${addon} is ${actual}, expected ${arch}`);
    if (addon === conptyPath(arch)) {
      const { verifyBinding } = require('../../web/server/lib/terminal/conpty/loader.cjs');
      verifyBinding(addonPath, arch, require('../../web/package.json').dependencies['node-pty']);
    }
  }
  const ripgrep = path.join(resourcesPath, 'ripgrep', RIPGREP_BINARY);
  if (!fs.existsSync(ripgrep)) {
    problems.push(`${ripgrep} is missing; run prepare:ripgrep before packaging`);
  }
  const notifier = notifierPath(resourcesPath, target);
  if (!fs.existsSync(notifier)) {
    problems.push(`${notifier} is missing; run build:notifier before packaging`);
  }
  if (problems.length > 0) {
    throw new Error(`Packaged app contents check failed for ${asarPath}:\n- ${problems.join('\n- ')}`);
  }
};

module.exports = { readAsarFiles, findPackagedAppContentProblems, notifierPath, verifyPackagedAppContents };

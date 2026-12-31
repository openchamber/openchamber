const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Arch } = require('electron-builder');
const { setExecutableUuid } = require('./macos-executable-uuid.cjs');
const { verifyPackagedAppContents } = require('./packaged-app-contents.cjs');
const { writeDirectoryUpdateConfig } = require('./directory-update-config.cjs');

module.exports = async (context) => {
  const { appInfo } = context.packager;
  const contentsPath = path.join(context.appOutDir, `${appInfo.productFilename}.app`, 'Contents');
  const resourcesPath = context.electronPlatformName === 'darwin'
    ? path.join(contentsPath, 'Resources')
    : path.join(context.appOutDir, 'resources');
  const { readBinaryArchitecture } = await import('./binary-architecture.mjs');
  verifyPackagedAppContents(resourcesPath, { platform: context.electronPlatformName, arch: Arch[context.arch] }, readBinaryArchitecture);
  if (context.electronPlatformName === 'darwin') finishMacPackage(context, resourcesPath);
};

function finishMacPackage(context, resourcesPath) {
  const { appInfo } = context.packager;
  const contentsPath = path.dirname(resourcesPath);
  writeDirectoryUpdateConfig(context, resourcesPath);
  require('./build-mac-vibrancy.cjs')(resourcesPath, Arch[context.arch]);

  const executablePath = path.join(contentsPath, 'MacOS', appInfo.productFilename);
  setExecutableUuid(executablePath, appInfo.id);
  if (context.arch === Arch.arm64) {
    execFileSync('codesign', ['--force', '--sign', '-', executablePath], { stdio: 'inherit' });
  }

  const iconsDir = process.env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary' ? 'icons-canary' : 'icons';
  const sourceAssetsPath = path.join(__dirname, '..', 'resources', iconsDir, 'Assets.car');

  if (!fs.existsSync(sourceAssetsPath)) {
    throw new Error(`Missing compiled app icon asset catalog at ${sourceAssetsPath}`);
  }

  fs.copyFileSync(sourceAssetsPath, path.join(resourcesPath, 'Assets.car'));

  const agentsPath = path.join(contentsPath, 'Library', 'LaunchAgents');
  fs.mkdirSync(agentsPath, { recursive: true });
  fs.writeFileSync(path.join(agentsPath, `${appInfo.id}.server.plist`), serverAgentPlist(appInfo));
}

module.exports.finishMacPackage = finishMacPackage;

const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const serverAgentPlist = (appInfo) => {
  const helper = `${appInfo.productFilename} Helper`;
  const bootstrap = "import(require('node:path').join(process.execPath, '../../../../..', 'Resources/app.asar/dist-bundle/agent.mjs'))";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(appInfo.id)}.server</string>
  <key>BundleProgram</key>
  <string>Contents/Frameworks/${xml(helper)}.app/Contents/MacOS/${xml(helper)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(helper)}</string>
    <string>--title=OpenChamber Server</string>
    <string>-e</string>
    <string>${xml(bootstrap)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>ELECTRON_RUN_AS_NODE</key>
    <string>1</string>
  </dict>
  <key>AssociatedBundleIdentifiers</key>
  <array>
    <string>${xml(appInfo.id)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>AbandonProcessGroup</key>
  <true/>
</dict>
</plist>
`;
};

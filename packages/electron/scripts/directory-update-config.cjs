const fs = require('node:fs');
const path = require('node:path');

module.exports.writeDirectoryUpdateConfig = ({ targets, packager }, resourcesPath) => {
  if (targets.some(target => target.name === 'dmg' || target.name === 'zip')) return;
  const { provider, owner, repo } = packager.config.publish;
  const { updaterCacheDirName } = packager.appInfo;
  fs.writeFileSync(path.join(resourcesPath, 'app-update.yml'), JSON.stringify({ provider, owner, repo, updaterCacheDirName }));
};

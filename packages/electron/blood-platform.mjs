export function bloodPlatform(platform = process.platform) {
  switch (platform) {
    case 'win32':
      return {
        builder: 'win', electron: 'electron.exe', launcher: 'bin/openchamber-server.exe', core: 'launch.exe',
      };
    case 'darwin':
    case 'linux':
      return {
        builder: platform === 'darwin' ? 'mac' : 'linux',
        electron: platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron',
        launcher: 'bin/openchamber-server', core: 'launch',
      };
    default:
      throw new Error(`Unsupported desktop Blood platform: ${platform}`);
  }
}

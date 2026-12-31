import { homedir } from 'node:os';
import { join } from 'node:path';

export function ghConfigDir() {
  const { GH_CONFIG_DIR, XDG_CONFIG_HOME, APPDATA } = process.env;
  if (GH_CONFIG_DIR) return GH_CONFIG_DIR;
  if (XDG_CONFIG_HOME) return join(XDG_CONFIG_HOME, 'gh');
  if (process.platform === 'win32' && APPDATA) return join(APPDATA, 'GitHub CLI');
  return join(homedir(), '.config', 'gh');
}

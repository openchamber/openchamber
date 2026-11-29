import os from 'node:os';
import path from 'node:path';
import { assignInjectedEnv } from '@openchamber/web/server/lib/injected-env.js';

export function configureDevDataDir(env, packaged, home = os.homedir()) {
  const defaultDataDir = path.join(home, '.config', packaged ? 'vexon' : 'vexon-dev');
  const dataDir = env.OPENCHAMBER_DATA_DIR?.trim() || defaultDataDir;
  const updates = {};
  if (!env.OPENCHAMBER_DATA_DIR?.trim()) {
    updates.OPENCHAMBER_DATA_DIR = defaultDataDir;
  }
  if (!env.OPENCODE_CONFIG_DIR?.trim()) {
    updates.OPENCODE_CONFIG_DIR = path.join(dataDir, 'opencode');
  }
  if (!env.XDG_DATA_HOME?.trim()) {
    updates.XDG_DATA_HOME = path.join(dataDir, 'xdg-data');
  }
  if (Object.keys(updates).length > 0) {
    assignInjectedEnv(env, updates);
  }
}

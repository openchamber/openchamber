import os from 'node:os';
import { join, resolve } from 'node:path';

export function openChamberDataDir() {
  const dir = process.env.OPENCHAMBER_DATA_DIR;
  return dir ? resolve(dir) : join(os.homedir(), '.config', 'openchamber');
}

import { join, resolve, sep } from 'node:path';
import { binding } from '../../native.js';
import type { JsonValue } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/opencode-plugin.js';
export type { OpenCodePluginDelivery } from '../../../contracts/lib/guests/opencode-plugin.js';

export const openCodePluginDelivery = binding<typeof API.openCodePluginDelivery>('spaces.pluginDelivery');
const entries = binding<(manifest: JsonValue) => string[]>('spaces.pluginEntries');
export const resolveOpenCodePluginFolder: typeof API.resolveOpenCodePluginFolder = async (fs, root, relative) => {
  try {
    const base = await fs.realpath(root);
    const dir = await fs.realpath(resolve(base, relative));
    if (!dir.startsWith(base + sep) || !(await fs.stat(dir)).isDirectory()) return null;
    let manifest: JsonValue;
    try { manifest = JSON.parse(await fs.readFile(join(dir, 'package.json'), 'utf8')); }
    catch { manifest = null; }
    for (const candidate of entries(manifest)) {
      try {
        const file = await fs.realpath(resolve(dir, candidate));
        if (file.startsWith(dir + sep) && (await fs.stat(file)).isFile()) return dir;
      } catch { continue; }
    }
  } catch { return null; }
  return null;
};

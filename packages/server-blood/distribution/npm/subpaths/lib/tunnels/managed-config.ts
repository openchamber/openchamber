import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { createManagedTunnelConfigRuntime as Create, ManagedRemoteTunnelEntry as Entry,
  ManagedRemoteTunnelPreset as Preset, ManagedTunnelConfigDependencies } from '../../../contracts/lib/tunnels/managed-config.js';
export type * from '../../../contracts/lib/tunnels/managed-config.js';

type Normalize = ManagedTunnelConfigDependencies<unknown>['normalizeManagedRemoteTunnelHostname'];
const sanitize = binding<(rows: unknown[], normalize: Normalize) => Entry[]>('account.managedEntries');
const align = binding<(rows: Entry[], presets: Preset[]) => Entry[]>('account.managedPresets');
const config = z.object({ tunnels: z.array(z.unknown()) });
const text = z.string();
const input = z.object({ id: text, name: text, hostname: text, token: text });

export const createManagedTunnelConfigRuntime: typeof Create = ({
  fsPromises: fs, path, normalizeManagedRemoteTunnelHostname: hostnameOf, normalizeManagedRemoteTunnelPresets: presetsOf,
  constants: { CLOUDFLARE_MANAGED_REMOTE_TUNNELS_FILE_PATH: file, CLOUDFLARE_LEGACY_NAMED_TUNNELS_FILE_PATH: legacy,
    CLOUDFLARE_MANAGED_REMOTE_TUNNELS_VERSION: version },
}) => {
  const serialize = createKeyedSerializer();
  async function save(tunnels: Entry[]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ version, tunnels }, null, 2), { encoding: 'utf8', mode: 0o600 });
  }
  async function read() {
    for (const source of [file, legacy]) {
      try {
        const parsed = config.safeParse(JSON.parse(await fs.readFile(source, 'utf8')));
        const tunnels = parsed.success ? sanitize(parsed.data.tunnels, hostnameOf) : [];
        if (source === legacy) await save(tunnels);
        return { version, tunnels };
      } catch (error) {
        if (isMissingFileError(error)) continue;
        console.warn(source === legacy ? 'Failed to migrate legacy named tunnel config file:' : 'Failed to read managed remote tunnel config file:', error);
        break;
      }
    }
    return { version, tunnels: [] };
  }
  const edit = (change: (rows: Entry[]) => Entry[]) => serialize(file, async () => {
    const current = sanitize((await read()).tunnels, hostnameOf);
    await save(sanitize(change(current), hostnameOf));
  });
  return {
    readManagedRemoteTunnelConfigFromDisk: read,
    async syncManagedRemoteTunnelConfigWithPresets(value) {
      const presets = presetsOf(value) ?? [];
      await edit(rows => align(rows, presets));
    },
    async upsertManagedRemoteTunnelToken(value) {
      const parsed = input.safeParse(value);
      if (!parsed.success) return;
      const [entry] = sanitize([{ ...parsed.data, updatedAt: 0 }], hostnameOf);
      if (entry) await edit(rows => rows.filter(row => row.id !== entry.id && row.hostname !== entry.hostname).concat({ ...entry, updatedAt: Date.now() }));
    },
    async resolveManagedRemoteTunnelToken({ presetId, hostname }) {
      const id = presetId.trim();
      const host = hostnameOf(hostname);
      const { tunnels } = await read();
      return tunnels.find(row => row.id === id)?.token ?? tunnels.find(row => row.hostname === host)?.token ?? '';
    },
  };
};

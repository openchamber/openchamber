import { z } from 'zod';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createSettingsFileReplace } from '../settings/settings-file-replace.js';
import { updateRawSettingsFile } from '../settings/settings-update-read.js';
import type { createRelayKeyStore as StoreFactory, RelayJwkPair } from '../../../contracts/lib/relay/key-store.js';

const names = { signing: 'signingKey', encryption: 'encryptionKey' } as const;
const legacyNames = { signingKey: 'relaySigningKey', encryptionKey: 'relayEncryptionKey' } as const;
const jwk = z.looseObject({ kty: z.string().min(1) });
const pair = z.looseObject({ privateJwk: jwk, publicJwk: jwk });
const isPair = (value: unknown): value is RelayJwkPair => pair.safeParse(value).success;
const identity = z.looseObject({ signingKey: pair.optional(), encryptionKey: pair.optional() });
type Stored = { signingKey?: RelayJwkPair; encryptionKey?: RelayJwkPair };

export const createRelayKeyStore: typeof StoreFactory = ({
  fsPromises: fs, dataDir, path, readSettingsStrict, logger = console,
  removeLegacySettings = fields => updateRawSettingsFile(path.join(dataDir, 'settings.json'), doc => {
    if (!fields.some(field => Object.hasOwn(doc, field))) return false;
    for (const field of fields) delete doc[field];
  }, { replaceFile: createSettingsFileReplace(fs).replaceFile }),
}) => {
  const file = path.join(dataDir, 'relay-identity.json');
  const serialize = createKeyedSerializer();
  let generation = 0;
  async function read(): Promise<Stored> {
    let raw;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (isMissingFileError(error)) return {};
      throw error;
    }
    try {
      return identity.parse(JSON.parse(raw));
    } catch (cause) {
      throw new Error(`Relay identity file is corrupt: ${file} (fix or remove it, then retry)`, { cause });
    }
  }
  async function write(store: Stored) {
    const dir = path.dirname(file);
    const fresh = await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (fresh && process.platform !== 'win32') await fs.chmod(dir, 0o700);
    const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      await fs.writeFile(temp, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
      if (process.platform !== 'win32') await fs.chmod(temp, 0o600);
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  async function removeMoved(store?: Stored) {
    const settings = await readSettingsStrict();
    const stale = Object.values(names).filter(key => !store || pair.safeParse(store[key]).success)
      .map(key => legacyNames[key]).filter(key => Object.hasOwn(settings, key));
    if (stale.length) await removeLegacySettings(stale);
  }
  return {
    generation: () => generation,
    getOrCreate: (slot, generate) => serialize(file, async () => {
      const field = names[slot];
      let store = await read();
      if (!store[field]) {
        const legacy = (await readSettingsStrict())[legacyNames[field]];
        store = await read();
        if (!store[field]) {
          store[field] = isPair(legacy) ? legacy : await generate();
          await write(store);
        }
      }
      await removeMoved(store).catch(error => logger.warn('[relay-identity] Could not remove the moved relay keys from settings.json:', error));
      const result = store[field];
      if (!result) throw new Error('Relay identity key is missing');
      return result;
    }),
    reset: () => serialize(file, async () => {
      const store = await read();
      delete store.signingKey;
      delete store.encryptionKey;
      await write(store);
      await removeMoved();
      generation++;
    }),
  };
};

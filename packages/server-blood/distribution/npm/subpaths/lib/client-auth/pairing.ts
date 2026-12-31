import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { constantTimeEqual, hasChmod, isStoredInput, normalizeOptionalString, normalizeTimestamp, safeJsonParse } from './inputs.js';
import { CLIENT_POLICY_REFUSAL, refusesClientKindByPolicy } from './client-policy.js';
import { resolveClientDedupeKey } from './hub-clients.js';
import type * as Pair from '../../../contracts/lib/client-auth/pairing.js';
import type {
  ClientInput, PairingClientKind, PairingInput, PairingSession, RedemptionInput, StoredPairingSession, StoredInput,
} from './contracts.js';

type Defaults = { id(): string; createdAt(): string; expiresAt(): string; fingerprint(): string };
type Attempt = { pairingId: string; clientKind: PairingClientKind; secret: string; dedupeKey: string | null };
export const normalizePairingClientKind = binding<typeof Pair.normalizePairingClientKind>('account.pairKind');
const kinds = binding<(value: PairingInput['allowedClientKinds'], refuses: (kind: string) => boolean) => PairingClientKind[]>('account.pairKinds');
const record = binding<(value: StoredInput, defaults: Defaults, timestamp: typeof normalizeTimestamp) => StoredPairingSession>('account.pairRecord');
const view = binding<(value: StoredPairingSession) => PairingSession>('account.pairPublic');
const live = binding<(value: StoredPairingSession, time: number, retention?: number) => boolean>('account.pairLive');
const redeem = binding<(input: RedemptionInput, refuses: (kind: string) => boolean,
  dedupe: typeof resolveClientDedupeKey) => Attempt | null>('account.pairRedeem');
const clientInput = binding<(session: StoredPairingSession, input: RedemptionInput, attempt: Attempt,
  matches: (stored: string, value: string) => boolean) => ClientInput | null>('account.pairClient');
const invalid = () => Object.assign(new Error('Invalid or expired pairing session'), { statusCode: 400 });
export const refusePairingByPolicy: typeof Pair.refusePairingByPolicy = (req, res, next) => {
  if (kinds(req.body?.allowedClientKinds, refusesClientKindByPolicy).length) return next();
  res.status(403).json({ ...CLIENT_POLICY_REFUSAL });
};

export const createClientPairingRuntime: typeof Pair.createClientPairingRuntime = ({
  fsPromises: fs, path, crypto, storePath: file, remoteClientAuthRuntime: auth, ttlMs = 600000, refusesClientKind = () => false,
} = {}) => {
  if (!fs || !path || !crypto || !file || !auth) {
    throw new Error('createClientPairingRuntime requires fsPromises, path, crypto, storePath, and remoteClientAuthRuntime');
  }
  const serialize = createKeyedSerializer();
  const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
  const defaults = {
    id: () => `pair_${crypto.randomBytes(12).toString('hex')}`,
    createdAt: () => new Date().toISOString(),
    expiresAt: () => new Date(Date.now() + ttlMs).toISOString(),
    fingerprint: () => crypto.randomBytes(4).toString('hex').toUpperCase().replace(/^(.{4})(.{4})$/, '$1-$2'),
  };
  const normalize = (entries: StoredInput[]) => entries.map(entry => record(entry, defaults, normalizeTimestamp))
    .filter(entry => entry.secretHash.length > 0);
  const read = async () => {
    try {
      const data = safeJsonParse(await fs.readFile(file, 'utf8'));
      return data && 'sessions' in data && Array.isArray(data.sessions) ? normalize(data.sessions.filter(isStoredInput)) : [];
    } catch (error) {
      if (isMissingFileError(error)) return [];
      throw error;
    }
  };
  const save = async (entries: StoredPairingSession[]) => {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, JSON.stringify({ version: 1, sessions: normalize(entries) }, null, 2), { mode: 0o600 });
    if (hasChmod(fs)) await fs.chmod?.(file, 0o600).catch(() => undefined);
  };
  return {
    async createPairingSession({ label, clientName, allowedClientKinds, createdByClientId, usesRelay, localOnly } = {}) {
      const allowed = kinds(allowedClientKinds, refusesClientKind);
      if (!allowed.length) throw Object.assign(new Error(CLIENT_POLICY_REFUSAL.error), { statusCode: 403, code: CLIENT_POLICY_REFUSAL.code });
      return serialize(file, async () => {
        const entries = await read();
        const time = Date.now();
        const retained = entries.filter(entry => live(entry, time, ttlMs));
        const secret = crypto.randomBytes(32).toString('base64url');
        const session = record({
          id: defaults.id(), secretHash: hash(secret), label, clientName, allowedClientKinds: allowed, createdByClientId, usesRelay, localOnly,
        }, defaults, normalizeTimestamp);
        await save([...retained, session]);
        return { pairing: { ...view(session), secret } };
      });
    },
    listPendingSessions: () => serialize(file, async () => (await read()).filter(entry => live(entry, Date.now())).map(entry => view(entry))),
    hasActiveRelaySession: () => serialize(file, async () => (await read()).some(entry => entry.usesRelay && live(entry, Date.now()))),
    async cancelPairingSession(id) {
      const key = normalizeOptionalString(id);
      if (!key) return { cancelled: false };
      return serialize(file, async () => {
        const entries = await read();
        const session = entries.find(entry => entry.id === key);
        if (!session) return { cancelled: false };
        session.cancelledAt ||= defaults.createdAt();
        await save(entries);
        return { cancelled: true, pairing: view(session) };
      });
    },
    async redeemPairingSession(input = {}) {
      const attempt = redeem(input, refusesClientKind, resolveClientDedupeKey);
      if (!attempt) throw invalid();
      return serialize(file, async () => {
        const entries = await read();
        const session = entries.find(entry => entry.id === attempt.pairingId);
        if (!session || !live(session, Date.now())) throw invalid();
        const client = clientInput(session, input, attempt, (stored, value) => constantTimeEqual(stored, hash(value), crypto));
        if (!client) throw invalid();
        const created = await auth.createClient(client);
        session.usedAt = defaults.createdAt();
        session.clientId = created.client?.id || null;
        await save(entries);
        return { pairing: view(session), client: created.client, token: created.token, replacedClientIds: created.replacedClientIds ?? [] };
      });
    },
  };
};

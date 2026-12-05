import { aad, crockfordFromBits, fromBase64Url, groupCode } from './bytes.ts';
import { AccountCoreError, fail } from './errors.ts';
import { advancePin, headDigest, parseHead, verifyChainFrom, verifyFirstHead, type HeadPin, type SignedHead, type VerifiedHead } from './head.ts';
import { accountKeyspace } from './ids.ts';
import { LABEL, sha256 } from './kdf.ts';

export const SAFETY_CODE_LENGTH = 26;

export const safetyCode = async (root: string): Promise<string> =>
  groupCode(crockfordFromBits(await sha256(aad(`${LABEL} safety code`, fromBase64Url(root))), SAFETY_CODE_LENGTH * 5), 4);

export type ContactPin = { accountId: string; root: string; incarnation: string; head: HeadPin };

export type ContactDevice = { id: string; encPub: string; signPub: string };

export type VerifiedContact = ContactPin & { devices: ContactDevice[]; newest: VerifiedHead };

export type ContactProblem = 'account-mismatch' | 'root-changed' | 'rollback' | 'fork' | 'invalid';

export class ContactError extends Error {
  readonly problem: ContactProblem;

  constructor(problem: ContactProblem, message: string) {
    super(message);
    this.name = 'ContactError';
    this.problem = problem;
  }
}

const activeDevices = (verified: VerifiedHead): ContactDevice[] =>
  verified.head.devices.filter((device) => device.revokedSeq === null).map(({ id, encPub, signPub }) => ({ id, encPub, signPub }));

const firstOf = (heads: SignedHead[]): SignedHead => {
  const first = heads.find((signed) => {
    try {
      return parseHead(signed.bytes).seq === 1;
    } catch {
      return false;
    }
  });
  if (!first) throw new ContactError('invalid', 'The chain has no first head');
  return first;
};

const asContactError = (error: unknown): never => {
  if (error instanceof ContactError) throw error;
  if (error instanceof AccountCoreError && error.code === 'fork-detected') throw new ContactError('fork', error.message);
  if (error instanceof AccountCoreError) throw new ContactError('invalid', error.message);
  throw error;
};

export const verifyContact = async (accountId: string, heads: SignedHead[], pin: ContactPin | null): Promise<VerifiedContact> => {
  try {
    const first = await verifyFirstHead(firstOf(heads));
    if (first.head.keyspace !== accountKeyspace(accountId)) throw new ContactError('account-mismatch', 'The chain belongs to another account');
    if (pin && pin.accountId !== accountId) throw new ContactError('account-mismatch', 'This email now names another account');
    if (pin && first.digest !== pin.root) throw new ContactError('root-changed', 'Their keys changed since the last send');
    const newest = pin ? await advancePin(pin.head, heads).catch((error: unknown) => {
      if (error instanceof AccountCoreError && error.code === 'fork-detected' && !heads.some((signed) => parseHead(signed.bytes).seq >= pin.head.seq)) {
        throw new ContactError('rollback', 'The directory returned an older state of their keys');
      }
      throw error;
    }) : await verifyChainFrom(first, heads);
    if (pin && newest.head.seq < pin.head.seq) throw new ContactError('rollback', 'The directory returned an older state of their keys');
    return {
      accountId, root: first.digest, incarnation: first.head.incarnation, head: { seq: newest.head.seq, digest: newest.digest },
      devices: activeDevices(newest), newest,
    };
  } catch (error) {
    return asContactError(error);
  }
};

export const rootOfChain = async (heads: SignedHead[]): Promise<string> => headDigest(firstOf(heads).bytes);

export const assertContactDevice = (contact: VerifiedContact, deviceId: string, wrapped: readonly string[]): ContactDevice => {
  const device = contact.devices.find((candidate) => candidate.id === deviceId);
  if (!device || !wrapped.includes(deviceId)) return fail('bad-signature', 'The answer was signed by a device the page did not go to');
  return device;
};

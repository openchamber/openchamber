import { z } from 'zod';

import {
  aad,
  cutoverManifestSchema,
  jsonObjectSchema,
  toEcPrivateJwk,
  acceptObject,
  advancePin,
  assertKeyCommit,
  contextSalt,
  diff3,
  encodeCutover,
  enrolmentCodeKey,
  enrolmentCommit,
  enrolmentMatchChoices,
  enrolmentMatchCode,
  enrolmentTag,
  envelopeDigest,
  formatRecoveryKit,
  fromBase64Url,
  importEcdhPrivateJwk,
  isAccountCoreError,
  keyCommit,
  logicalKey,
  mergeFields,
  namespaceDataKey,
  normalizeEnrolmentCode,
  objectHeaderSchema,
  objectId,
  objectIdKey,
  openKeyGrant,
  openKeyring,
  openObject,
  openRecord,
  openRecoveryBox,
  parseCutover,
  parseRecoveryKit,
  publicKeyFromPrivateJwk,
  recoveryAdmission,
  recoveryAdmissionHash,
  sealKeyGrant,
  sealKeyring,
  sealObject,
  sealRecord,
  sealRecoveryBox,
  toBase64Url,
  uint32,
  verifyChainFromFirst,
  verifyFirstHead,
  verifyNextHead,
  ecdhSharedSecret,
  type Compression,
  type SharedSecretSource,
  type VerifiedHead,
} from '../src/index.ts';
import bytesVectors from '../vectors/bytes.json' with { type: 'json' };
import cutoverVectors from '../vectors/cutover.json' with { type: 'json' };
import enrolmentVectors from '../vectors/enrolment.json' with { type: 'json' };
import enrolmentMatchVectors from '../vectors/enrolment-match.json' with { type: 'json' };
import envelopeVectors from '../vectors/envelope.json' with { type: 'json' };
import headVectors from '../vectors/head.json' with { type: 'json' };
import kdfVectors from '../vectors/kdf.json' with { type: 'json' };
import keyringVectors from '../vectors/keyring.json' with { type: 'json' };
import mergeVectors from '../vectors/merge.json' with { type: 'json' };
import objectIdVectors from '../vectors/object-id.json' with { type: 'json' };
import orgAdminVectors from '../vectors/org-admin.json' with { type: 'json' };
import recoveryVectors from '../vectors/recovery.json' with { type: 'json' };
import wrapVectors from '../vectors/wrap.json' with { type: 'json' };
import { deviceKeysOf, ephemeralPair } from './vector-helpers.ts';

export type VectorResult = { suite: string; name: string; ok: boolean; detail: string };

const u = fromBase64Url;
const overrideSchema = z.object({ purpose: z.string().optional(), keyspace: z.string().optional(), incarnation: z.string().optional(), generation: z.number().optional(), binding: z.string().optional() });
const fieldSideSchema = z.object({ value: jsonObjectSchema, t: z.number(), device: z.string() });
const mergeInputSchema = z.object({ base: jsonObjectSchema.nullable(), local: fieldSideSchema, remote: fieldSideSchema, sets: z.array(z.string()).optional() });
const fixtureOf = (fixture: { id: string; encJwk: JsonWebKey; signJwk: JsonWebKey; encPub: string; signPub: string }) => ({
  ...fixture, encJwk: toEcPrivateJwk(fixture.encJwk), signJwk: toEcPrivateJwk(fixture.signJwk),
});
const b = toBase64Url;
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => new Uint8Array((text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)));

class Mismatch extends Error {}

const same = (actual: string, expected: string, what: string): void => {
  if (actual !== expected) throw new Mismatch(`${what}: expected ${expected.slice(0, 80)}, got ${actual.slice(0, 80)}`);
};

const sameJson = <Actual, Expected>(actual: Actual, expected: Expected, what: string): void =>
  same(JSON.stringify(actual), JSON.stringify(expected), what);

const rejects = async (run: () => Promise<object | string | void>, code: string): Promise<void> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error && isAccountCoreError(error) && error.code === code) return;
    throw new Mismatch(`expected ${code}, got ${error instanceof Error && isAccountCoreError(error) ? error.code : String(error)}`);
  }
  throw new Mismatch(`expected ${code}, but it was accepted`);
};

type Case = { suite: string; name: string; run: () => Promise<void> };

const bytesCases = (): Case[] => [
  ...bytesVectors.base64url.valid.map((entry) => ({ suite: 'bytes', name: `base64url ${entry.text || 'empty'}`, run: async () => {
    same(b(unhex(entry.hex)), entry.text, 'encode');
    same(hex(u(entry.text)), entry.hex, 'decode');
  } })),
  ...bytesVectors.base64url.invalid.map((text) => ({ suite: 'bytes', name: `base64url rejects ${text}`, run: () => rejects(async () => u(text), 'unsupported-format') })),
  ...bytesVectors.aad.map((entry) => ({ suite: 'bytes', name: `aad ${entry.label}`, run: async () => same(b(aad(entry.label, ...entry.fields.map(u))), entry.expected, 'aad') })),
  ...bytesVectors.uint32.map((entry) => ({ suite: 'bytes', name: `uint32 ${entry.value}`, run: async () => same(hex(uint32(entry.value)), entry.hex, 'uint32') })),
  { suite: 'bytes', name: 'context salt', run: async () => same(b(contextSalt(bytesVectors.contextSalt.keyspace, bytesVectors.contextSalt.incarnation)), bytesVectors.contextSalt.expected, 'ctx') },
];

const kdfCases = (): Case[] => kdfVectors.keyCommits.map((entry) => ({
  suite: 'kdf', name: `key commit ${entry.generation}`,
  run: async () => same(b(await keyCommit(u(entry.adk), kdfVectors.keyspace, kdfVectors.incarnation, entry.generation)), entry.keyCommit, 'keyCommit'),
}));

const objectIdCases = (): Case[] => {
  const { keyspace, incarnation } = objectIdVectors;
  const idKey = u(objectIdVectors.idKey);
  return [
    ...objectIdVectors.cases.map((entry) => ({ suite: 'object-id', name: entry.components.join(' / '), run: async () => {
      same(logicalKey(...entry.components), entry.key, 'key');
      same(await objectId(await objectIdKey(idKey, keyspace, incarnation, entry.namespace), entry.key), entry.oid, 'oid');
    } })),
    ...objectIdVectors.reserved.map((entry) => ({ suite: 'object-id', name: `reserved ${entry.key}`, run: async () => {
      same(await objectId(await objectIdKey(idKey, keyspace, incarnation, entry.namespace), entry.key), entry.oid, 'oid');
      if (objectIdVectors.cases.some((other) => other.oid === entry.oid)) throw new Mismatch('An adapter key reached a reserved id');
    } })),
    { suite: 'object-id', name: 'NFC', run: async () => {
      same(logicalKey(objectIdVectors.nfc.decomposed), objectIdVectors.nfc.key, 'decomposed');
      same(logicalKey(objectIdVectors.nfc.composed), objectIdVectors.nfc.key, 'composed');
    } },
  ];
};

const envelopeCases = (compression: Compression): Case[] => {
  const { keyspace, incarnation } = envelopeVectors;
  const adk = (generation: number) => u(generation === 2 ? envelopeVectors.adk['2'] : envelopeVectors.adk['1']);
  const keyFor = (namespace: string, ks = keyspace, inc = incarnation) => (generation: number) => namespaceDataKey(adk(generation), ks, inc, namespace);
  const cases: Case[] = envelopeVectors.cases.map((entry) => ({ suite: 'envelope', name: entry.name, run: async () => {
    const address = { keyspace, incarnation, namespace: entry.namespace, oid: entry.oid };
    const envelope = u(entry.envelope);
    same(await envelopeDigest(envelope), entry.digest, 'digest');
    const opened = await openObject({ envelope, address, keyFor: keyFor(entry.namespace), compression });
    sameJson(opened.header, entry.header, 'header');
    same(b(opened.body), entry.body, 'body');
    same(String(opened.flags), String(entry.flags), 'flags');
    const sealed = await sealObject({
      key: await keyFor(entry.namespace)(entry.generation), generation: entry.generation, address, header: objectHeaderSchema.parse(entry.header),
      body: u(entry.body), compress: entry.compress === 'always' ? 'always' : entry.compress === 'auto' ? 'auto' : 'never', pad: entry.pad,
      compression, nonce: u(entry.nonce),
    });
    if (entry.exact) same(b(sealed), entry.envelope, 'sealed bytes');
    const reopened = await openObject({ envelope: sealed, address, keyFor: keyFor(entry.namespace), compression });
    same(b(reopened.body), entry.body, 'round trip body');
    same(String(reopened.flags), String(entry.flags), 'round trip flags');
  } }));
  for (const entry of envelopeVectors.rejections) {
    cases.push({ suite: 'envelope', name: `rejects ${entry.name}`, run: () => rejects(() => openObject({
      envelope: u(entry.envelope),
      address: { keyspace: entry.keyspace ?? keyspace, incarnation: entry.incarnation ?? incarnation, namespace: entry.namespace, oid: entry.oid },
      keyFor: keyFor(entry.namespace, entry.keyspace ?? keyspace, entry.incarnation ?? incarnation),
      compression,
    }), entry.expect) });
  }
  for (const entry of envelopeVectors.acceptance) {
    cases.push({ suite: 'envelope', name: `oid check: ${entry.name}`, run: async () => {
      const derived = await objectId(await objectIdKey(u(envelopeVectors.idKey), keyspace, incarnation, entry.namespace), entry.k);
      same(String(derived === entry.oid), String(entry.ok), 'oid matches');
    } });
  }
  return cases;
};

const wrapCases = (): Case[] => {
  const v = wrapVectors;
  const context = { keyspace: v.keyspace, incarnation: v.incarnation, generation: v.generation };
  const recipientOf = async (which: string): Promise<SharedSecretSource> => deviceKeysOf(fixtureOf(which === 'other' ? v.other : v.recipient));
  const purposeOf = (value: string): 'device-key' | 'recovery-key' => (value === 'recovery-key' ? 'recovery-key' : 'device-key');
  const cases: Case[] = v.cases.map((entry) => ({ suite: 'wrap', name: entry.name, run: async () => {
    const mode = entry.mode === 'code-bound' ? 'code-bound' as const : 'sealed' as const;
    const sealed = await sealKeyGrant({
      ...context, purpose: purposeOf(entry.purpose), mode, binding: entry.binding, recipientPublicKey: u(v.recipient.encPub), key: u(v.key), head: v.head,
      codeKey: mode === 'code-bound' ? u(v.codeKey) : undefined, ephemeral: await ephemeralPair(toEcPrivateJwk(v.ephemeral)), nonce: u(entry.nonce),
    });
    same(b(sealed), entry.wrap, 'wrap bytes');
    const opened = await openKeyGrant({
      ...context, purpose: purposeOf(entry.purpose), mode, binding: entry.binding, wrap: u(entry.wrap), recipient: await recipientOf('recipient'),
      codeKey: mode === 'code-bound' ? u(v.codeKey) : undefined, expectedHead: v.head,
    });
    same(b(opened.key), v.key, 'key');
  } }));
  for (const entry of v.rejections) {
    cases.push({ suite: 'wrap', name: `rejects ${entry.name}`, run: () => rejects(async () => {
      const base = v.cases[entry.case]!;
      const override = overrideSchema.parse(entry.override ?? {});
      const mode = base.mode === 'code-bound' ? 'code-bound' as const : 'sealed' as const;
      return openKeyGrant({
        keyspace: override.keyspace ?? context.keyspace, incarnation: override.incarnation ?? context.incarnation, generation: override.generation ?? context.generation,
        purpose: purposeOf(override.purpose ?? base.purpose), mode, binding: override.binding ?? base.binding, wrap: u(entry.wrap),
        recipient: await recipientOf(entry.recipient ?? 'recipient'),
        codeKey: mode === 'code-bound' ? u(entry.codeKey ?? v.codeKey) : undefined,
        expectedHead: entry.expectedHead,
      });
    }, entry.expect) });
  }
  return cases;
};

const headCases = (): Case[] => {
  const v = headVectors;
  const signed = (entry: { bytes: string; signature: string }) => ({ bytes: u(entry.bytes), signature: u(entry.signature) });
  const verifiedChain = async (): Promise<VerifiedHead[]> => {
    const out: VerifiedHead[] = [await verifyFirstHead(signed(v.chain[0]!))];
    for (const entry of v.chain.slice(1)) out.push(await verifyNextHead(out.at(-1)!, signed(entry)));
    return out;
  };
  const adk = (generation: number) => u(generation === 3 ? v.adk['3'] : generation === 2 ? v.adk['2'] : v.adk['1']);
  return [
    { suite: 'head', name: 'valid chain', run: async () => {
      const chain = await verifiedChain();
      chain.forEach((head, index) => same(head.digest, v.chain[index]!.digest, `digest ${index + 1}`));
      for (const head of chain) await assertKeyCommit(head.head, adk(head.head.generation));
      await rejects(() => assertKeyCommit(chain[4]!.head, adk(2)), 'key-commit-mismatch');
    } },
    ...v.invalid.map((entry) => ({ suite: 'head', name: `rejects ${entry.name}`, run: () => rejects(async () => {
      const chain = await verifiedChain();
      return verifyNextHead(chain[entry.prev]!, signed(entry));
    }, entry.expect) })),
    ...v.firstInvalid.map((entry) => ({ suite: 'head', name: `rejects ${entry.name}`, run: () => rejects(() => verifyFirstHead(signed(entry)), entry.expect) })),
    ...v.chains.map((entry) => ({ suite: 'head', name: `chain: ${entry.name}`, run: async () => {
      const run = () => (entry.first ? verifyChainFromFirst(entry.first, entry.heads.map(signed)) : advancePin(entry.pin ?? { seq: 0, digest: '' }, entry.heads.map(signed)));
      if (entry.expect) {
        await rejects(run, entry.expect);
        return;
      }
      same(String((await run()).head.seq), String(entry.expectSeq), 'newest seq');
    } })),
  ];
};

const keyringCases = (): Case[] => {
  const v = keyringVectors;
  const keys = new Map(Object.entries(v.keys).map(([generation, key]) => [Number(generation), u(key)]));
  return [
    { suite: 'keyring', name: 'seal and open', run: async () => {
      const bytes = await sealKeyring({ keyspace: v.keyspace, incarnation: v.incarnation, generation: v.generation, idKey: u(v.idKey), keys }, u(v.nonce));
      same(b(bytes), v.bytes, 'keyring bytes');
      const opened = await openKeyring({ bytes, currentKey: u(v.keys['3']), keyspace: v.keyspace, incarnation: v.incarnation, generation: 3, expectedDigest: v.digest });
      same(b(opened.idKey), v.idKey, 'id key');
      same(b(opened.keys.get(1) ?? new Uint8Array()), v.keys['1'], 'key 1');
    } },
    { suite: 'keyring', name: 'org keyring', run: async () => {
      const opened = await openKeyring({ bytes: u(v.org.bytes), currentKey: u(v.keys['1']), keyspace: v.org.keyspace, incarnation: v.incarnation, generation: 1, expectedDigest: v.org.digest });
      sameJson(opened.orgKeys?.get(1) ?? null, v.org.orgJwk, 'org key');
    } },
    ...v.rejections.map((entry) => ({ suite: 'keyring', name: `rejects ${entry.name}`, run: () => rejects(() => openKeyring({
      bytes: u(entry.bytes), currentKey: u(entry.currentKey), keyspace: entry.keyspace ?? v.keyspace, incarnation: entry.incarnation ?? v.incarnation,
      generation: entry.generation, expectedDigest: entry.digest ?? v.digest,
    }), entry.expect) })),
  ];
};

const enrolmentCases = (): Case[] => {
  const v = enrolmentVectors;
  return [
    { suite: 'enrolment', name: 'code key and tag', run: async () => {
      const codeKey = await enrolmentCodeKey(v.code, u(v.enrolNonce));
      same(b(codeKey), v.codeKey, 'code key');
      const input = { codeKey, keyspace: v.keyspace, enrolmentId: v.enrolmentId, deviceId: v.deviceId, encPub: u(v.encPub), signPub: u(v.signPub) };
      same(b(await enrolmentTag(input)), v.tag, 'tag');
      if (b(await enrolmentTag({ ...input, encPub: u(v.otherEncPub) })) === v.tag) throw new Mismatch('Swapped key gave the same tag');
      if (b(await enrolmentTag({ ...input, deviceId: 'devZ_vectors_000000000077' })) === v.tag) throw new Mismatch('Other device gave the same tag');
    } },
    ...v.normalization.map((entry) => ({ suite: 'enrolment', name: `normalize ${entry.input}`, run: async () => {
      if (entry.expected === null) await rejects(async () => normalizeEnrolmentCode(entry.input), 'bad-code');
      else same(normalizeEnrolmentCode(entry.input), entry.expected, 'normalized');
    } })),
  ];
};

const enrolmentMatchCases = (): Case[] => {
  const v = enrolmentMatchVectors;
  const input = { secret: u(v.secret), nonce: u(v.nonce), enrolmentId: v.enrolmentId, encPub: u(v.encPub), signPub: u(v.signPub), approverSignPub: u(v.approverSignPub) };
  return [
    { suite: 'enrolment', name: 'match code', run: async () => {
      same(b(await enrolmentCommit(input.secret)), v.commit, 'commit');
      same(await enrolmentMatchCode(input), v.code, 'code');
      same(await enrolmentMatchCode({ ...input, encPub: u(v.otherEncPub) }), v.codeWithOtherEnc, 'code with another encryption key');
      same(await enrolmentMatchCode({ ...input, signPub: u(v.otherSignPub) }), v.codeWithOtherSign, 'code with another signing key');
      same(await enrolmentMatchCode({ ...input, approverSignPub: u(v.otherSignPub) }), v.codeWithOtherApprover, 'code with another approver');
      if (v.codeWithOtherEnc === v.code || v.codeWithOtherSign === v.code || v.codeWithOtherApprover === v.code) throw new Mismatch('A swapped key gave the same match code');
      if (await enrolmentMatchCode({ ...input, enrolmentId: 'enrol_vectors_0000002' }) === v.code) throw new Mismatch('Another enrolment gave the same match code');
      if (await enrolmentMatchCode({ ...input, nonce: u(v.secret) }) === v.code) throw new Mismatch('Another challenge gave the same match code');
      const choices = await enrolmentMatchChoices(v.code, u(v.seed));
      same(choices.join(','), v.choices.join(','), 'choices');
      if (!choices.includes(v.code) || new Set(choices).size !== 3) throw new Mismatch('Choices must hold the code and two other codes');
    } },
  ];
};

const recoveryCases = (): Case[] => {
  const v = recoveryVectors;
  return [
    { suite: 'recovery', name: 'kit, admission, box', run: async () => {
      same(await formatRecoveryKit(u(v.secret)), v.kit, 'kit');
      const admission = await recoveryAdmission(u(v.secret), v.keyspace);
      same(b(admission), v.admission, 'admission');
      same(b(await recoveryAdmissionHash(admission)), v.admissionHash, 'admission hash');
      same(b(await sealRecoveryBox(u(v.secret), { ...v.contents, encPrivateJwk: toEcPrivateJwk(v.contents.encPrivateJwk), signPrivateJwk: toEcPrivateJwk(v.contents.signPrivateJwk) }, u(v.nonce))), v.box, 'box');
      sameJson(await openRecoveryBox(u(v.secret), v.keyspace, u(v.box)), v.contents, 'box contents');
    } },
    ...v.inputs.map((entry) => ({ suite: 'recovery', name: `kit input ${entry.ok ? 'accepted' : 'rejected'}: ${entry.input.slice(0, 16)}`, run: async () => {
      if (entry.ok) same(b(await parseRecoveryKit(entry.input)), v.secret, 'secret');
      else await rejects(() => parseRecoveryKit(entry.input), entry.expect ?? 'bad-code');
    } })),
    ...v.rejections.map((entry) => ({ suite: 'recovery', name: `rejects ${entry.name}`, run: () => rejects(() => openRecoveryBox(u(v.secret), entry.keyspace, u(entry.box)), entry.expect) })),
  ];
};

const cutoverCases = (): Case[] => [
  { suite: 'cutover', name: 'manifest bytes', run: async () => {
    same(b(encodeCutover(cutoverManifestSchema.parse(cutoverVectors.manifest))), cutoverVectors.bytes, 'manifest');
    sameJson(parseCutover(u(cutoverVectors.bytes)), cutoverVectors.parsed, 'parsed');
  } },
  ...cutoverVectors.acceptance.map((entry) => ({ suite: 'cutover', name: entry.name, run: async () => {
    const manifest = parseCutover(u(cutoverVectors.bytes));
    sameJson(acceptObject(entry.candidate, { ...entry.context, cutover: manifest }), entry.expected, 'verdict');
  } })),
];

const orgAdminCases = (compression: Compression): Case[] => {
  const v = orgAdminVectors;
  const orgKeyFor = async (): Promise<SharedSecretSource> => {
    const orgJwk = toEcPrivateJwk(v.org.encJwk);
    const privateKey = await importEcdhPrivateJwk(orgJwk);
    return { encPublicKey: await publicKeyFromPrivateJwk(orgJwk, 'ecdh'), deriveSharedSecret: (peer) => ecdhSharedSecret(privateKey, peer) };
  };
  return [
    { suite: 'org-admin', name: 'sealed record', run: async () => {
      const record = await sealRecord({
        keyspace: v.keyspace, incarnation: v.incarnation, generation: v.generation, orgEncPub: u(v.org.encPub), kind: v.kind, account: v.account,
        device: v.device, key: v.key, contentType: v.contentType, at: v.at, body: u(v.body), ephemeral: await ephemeralPair(toEcPrivateJwk(v.ephemeral)),
        contentKey: u(v.contentKey), recordId: u(v.recordId), wrapNonce: u(v.wrapNonce), nonce: u(v.nonce),
      });
      same(b(record), v.record, 'record bytes');
      const opened = await openRecord({ record: u(v.record), keyspace: v.keyspace, incarnation: v.incarnation, orgKeyFor, compression });
      same(opened.account, v.account, 'account');
      same(b(opened.body), v.body, 'body');
    } },
    ...v.tampered.map((entry) => ({ suite: 'org-admin', name: `rejects ${entry.name}`, run: () => rejects(() => openRecord({ record: u(entry.record), keyspace: v.keyspace, incarnation: v.incarnation, orgKeyFor, compression }), entry.expect) })),
  ];
};

const mergeCases = (): Case[] => [
  ...mergeVectors.fields.map((entry) => ({ suite: 'merge', name: `fields: ${entry.name}`, run: async () => sameJson(mergeFields(mergeInputSchema.parse(entry)), entry.expected, 'merge') })),
  ...mergeVectors.diff3.map((entry) => ({ suite: 'merge', name: `diff3: ${entry.name}`, run: async () => sameJson(diff3(entry.base, entry.local, entry.remote), entry.expected, 'diff3') })),
];

export const runVectors = async (compression: Compression): Promise<VectorResult[]> => {
  const cases = [
    ...bytesCases(), ...kdfCases(), ...objectIdCases(), ...envelopeCases(compression), ...wrapCases(), ...headCases(),
    ...keyringCases(), ...enrolmentCases(), ...enrolmentMatchCases(), ...recoveryCases(), ...cutoverCases(), ...orgAdminCases(compression), ...mergeCases(),
  ];
  const results: VectorResult[] = [];
  for (const entry of cases) {
    try {
      await entry.run();
      results.push({ suite: entry.suite, name: entry.name, ok: true, detail: '' });
    } catch (error) {
      results.push({ suite: entry.suite, name: entry.name, ok: false, detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
    }
  }
  return results;
};

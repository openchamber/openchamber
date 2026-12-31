import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import type { ApprovalSubject, VoiceKeysPatch } from '../../../contracts/lib/tts/voice-keys.js';
export type { ApprovalSubject, VoiceKeysPatch } from '../../../contracts/lib/tts/voice-keys.js';

export function speechServerOrigin(address: string | undefined) {
  const url = address ? URL.parse(address) : null;
  return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
}
const text = z.string().trim().min(1).max(1024);
const field = z.union([z.literal(''), z.null(), text]).optional();
export const voiceKeysPatchSchema = z.object({ openai: field, openaiCompatible: field, stt: field }).strict();
const origin = z.string().refine(value => speechServerOrigin(value) === value);
const grant = z.object({ provider: z.string().min(1), origin, entry: z.string().min(1).optional(), digest: z.string().min(1) });
const key = text.optional().catch(undefined);
const schema = z.object({ openai: key, openaiCompatible: key, stt: key,
  openaiCompatibleOrigins: z.array(origin).catch([]), providerApprovals: z.array(grant).optional().catch(undefined),
  identitySecret: z.string().min(32).optional().catch(undefined) });
type Keys = z.infer<typeof schema>;
const check = binding<(grants: Keys['providerApprovals'], provider: string | undefined, server: string, digest?: string, entry?: string) => boolean>('speech.grant');
const approve = binding<(keys: Keys, server: string | null, actual: string | undefined, expected: string, item: z.infer<typeof grant> | undefined, write: typeof save) => 'added' | 'kept' | 'refused'>('speech.approve');
const patch = binding<(keys: Keys, body: VoiceKeysPatch, server: string | null) => Keys>('speech.patch');
function read(): Keys {
  let raw: string;
  try { raw = readFileSync(join(openChamberDataDir(), 'voice-keys.json'), 'utf8'); }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) console.warn('[voice] voice-keys.json is unreadable:', error instanceof Error ? error.message : error);
    return { openaiCompatibleOrigins: [] };
  }
  try { return schema.parse(JSON.parse(raw)); }
  catch (error) {
    console.warn('[voice] voice-keys.json is malformed:', error instanceof Error ? error.message : error);
    return { openaiCompatibleOrigins: [] };
  }
}
function save(keys: Keys) {
  const dir = openChamberDataDir();
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'voice-keys.json');
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(keys, null, 2), { mode: 0o600 });
  renameSync(temp, file);
}
const secret = randomBytes(32);
const digest = (value: string, salt: string | Buffer) => createHmac('sha256', salt).update(value).digest('base64url');
export const keyIdOf = (value: string) => digest(value, secret);
export const readVoiceKey = (kind: keyof VoiceKeysPatch) => read()[kind];
export function describeVoiceKeys() {
  const keys = read();
  return { openai: Boolean(keys.openai), openaiCompatible: Boolean(keys.openaiCompatible), stt: Boolean(keys.stt) };
}
export function updateVoiceKeys(body: VoiceKeysPatch, speechServer?: string) {
  const values = voiceKeysPatchSchema.parse(body);
  save(patch(read(), values, speechServerOrigin(speechServer)));
  return describeVoiceKeys();
}
export function speechServerKeyId() {
  const value = readVoiceKey('openaiCompatible');
  return value === undefined ? undefined : keyIdOf(value);
}
export function readSpeechServerKey(address: string) {
  const { openaiCompatible: value, openaiCompatibleOrigins } = read();
  if (!value) return null;
  const server = speechServerOrigin(address);
  return { keyId: keyIdOf(value), approvedKey: server && openaiCompatibleOrigins.includes(server) ? value : undefined };
}
export function approveSpeechServer(address: string, keyId: string) {
  const keys = read();
  return approve(keys, speechServerOrigin(address), keys.openaiCompatible && keyIdOf(keys.openaiCompatible), keyId, undefined, save);
}
export function hasProviderServerGrant(server: string, provider: string | undefined) {
  return check(read().providerApprovals, provider, server);
}
export function isProviderServerApproved(provider: ApprovalSubject, server: string) {
  const keys = read();
  return !!keys.identitySecret && check(keys.providerApprovals, provider.id, server, digest(provider.key, keys.identitySecret), provider.credentialID);
}
export function approveProviderServer(provider: ApprovalSubject, address: string, keyId: string) {
  const server = speechServerOrigin(address);
  if (!server) return 'refused';
  const keys = read();
  keys.identitySecret ??= randomBytes(32).toString('base64url');
  return approve(keys, server, keyIdOf(provider.key), keyId, { provider: provider.id, origin: server,
    entry: provider.credentialID, digest: digest(provider.key, keys.identitySecret) }, save);
}

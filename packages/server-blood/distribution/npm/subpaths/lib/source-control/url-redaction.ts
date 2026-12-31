import { createHash } from 'node:crypto';
import { binding } from '../../native.js';

const disk = binding<(url: string | null | undefined, platform: NodeJS.Platform) => boolean>('forges.disk');
const normalize = binding<(remote: string, fingerprint: boolean) => string>('forges.remote');
const clean = binding<(text: string, replace: (url: string) => string) => string>('forges.redact');
export function isDiskPathRemoteUrl(url: string | null | undefined, platform = process.platform) {
  return disk(url, platform);
}
export function redactRemoteUrl(value: string | null | undefined) {
  return normalize(String(value || '').trim(), false);
}
export function fingerprintRemoteUrl(value: string | null | undefined) {
  return createHash('sha256').update(normalize(String(value || '').trim(), true)).digest('base64url');
}
export function redactSensitiveText<Value>(value: Value) {
  return clean(String(value || ''), url => {
    const remote = url.replace(/[),.;\]}]+$/, '');
    return redactRemoteUrl(remote) + url.slice(remote.length);
  });
}

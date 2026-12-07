import { toBase64Url, utf8 } from './bytes.ts';
import { fail } from './errors.ts';
import { hmacSha256 } from './kdf.ts';

export const RESERVED_KEYS = { cutover: '$cutover', state: '$state' } as const;
const OID = /^[A-Za-z0-9_-]{22}$/;

const encodeComponent = (component: string, first: boolean): string => {
  if (component.length === 0) return fail('invalid-input', 'Logical key components are not empty');
  const escaped = component.normalize('NFC').replaceAll('%', '%25').replaceAll('/', '%2F');
  return first && escaped.startsWith('$') ? `%24${escaped.slice(1)}` : escaped;
};

export const logicalKey = (...components: string[]): string => {
  if (components.length === 0) return fail('invalid-input', 'A logical key has at least one component');
  return components.map((component, index) => encodeComponent(component, index === 0)).join('/');
};

export const logicalKeyComponents = (key: string): string[] => key.split('/').map((component) => {
  if (!/^(?:[^%]|%2[45F])*$/.test(component)) return fail('invalid-input', 'Bad escape in a logical key');
  return component.replace(/%(2[45F])/g, (_match, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
});

export const isReservedKey = (key: string): boolean => key.startsWith('$');

export const objectId = async (idKey: CryptoKey, key: string): Promise<string> =>
  toBase64Url((await hmacSha256(idKey, utf8(key))).subarray(0, 16));

export const isObjectId = (value: string): boolean => OID.test(value);

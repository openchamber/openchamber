import { fromBase64UrlOfLength, randomBytes, toBase64Url } from './bytes.ts';
import { fail } from './errors.ts';

const KEYSPACE = /^[a-z]+(:[A-Za-z0-9_-]+)+$/;
const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;
const NAMESPACE = /^[a-z][a-z0-9-]{1,40}$/;

export const assertKeyspaceId = (value: string): string =>
  KEYSPACE.test(value) && value.length <= 256 ? value : fail('invalid-input', 'Invalid keyspace id');

export const assertDeviceId = (value: string): string =>
  DEVICE_ID.test(value) ? value : fail('invalid-input', 'Invalid device id');

export const assertNamespace = (value: string): string =>
  NAMESPACE.test(value) ? value : fail('invalid-input', 'Invalid namespace');

export const assertIncarnation = (value: string): string => {
  fromBase64UrlOfLength(value, 16);
  return value;
};

export const isKeyspaceId = (value: string): boolean => KEYSPACE.test(value) && value.length <= 256;
export const isDeviceId = (value: string): boolean => DEVICE_ID.test(value);
export const isNamespace = (value: string): boolean => NAMESPACE.test(value);

export const newIncarnation = (): string => toBase64Url(randomBytes(16));
export const newEnrolmentId = (): string => toBase64Url(randomBytes(18));
export const accountKeyspace = (accountId: string): string => assertKeyspaceId(`acct:${accountId}`);
export const orgAdminKeyspace = (orgId: string): string => assertKeyspaceId(`org:${orgId}:admin`);
export const isOrgAdminKeyspace = (keyspace: string): boolean => /^org:[A-Za-z0-9_-]+:admin$/.test(keyspace);

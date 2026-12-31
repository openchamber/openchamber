import path from 'node:path';

import { isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';

const secretFields = new Set(['apikey', 'clientsecret', 'password', 'passphrase', 'token', 'secret', 'authorization', 'accesstoken', 'refreshtoken', 'idtoken', 'privatekey', 'authtoken', 'bearertoken', 'secretaccesskey', 'sessiontoken']);
const secretMaps = new Set(['headers', 'env', 'environment']);
const safeCommandFlags = new Set(['-y', '--yes', '--stdio']);

export const configFieldName = (field: string) => field.toLowerCase().replace(/[-_]/g, '');
export const isConfigSecretMap = (field: string) => secretMaps.has(configFieldName(field));
export const isConfigSecretField = (field: string, parent: string) =>
  isConfigSecretMap(parent) || secretFields.has(configFieldName(field)) || (configFieldName(parent) === 'tls' && configFieldName(field) === 'key');
export const isAbsoluteConfigPath = (value: string) => path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
export const hasOpaqueCommandArguments = (args: JsonValue[]) => args.slice(1)
  .some((arg) => !isString(arg) || (!safeCommandFlags.has(arg) && !isAbsoluteConfigPath(arg)));

export const hasConfigSecrets = (value: JsonValue, field = '', parent = ''): boolean => {
  if (isConfigSecretField(field, parent)) return true;
  if (configFieldName(field) === 'command' && Array.isArray(value) && hasOpaqueCommandArguments(value)) return true;
  if (Array.isArray(value)) return value.some((entry) => hasConfigSecrets(entry, '', field));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([key, child]) => child !== undefined && hasConfigSecrets(child, key, field));
};

import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { getLinearAuth, getLinearAuthFilePath } from './auth.js';
import { writeJsonFile } from './json-file.js';
import { isPlainObject, readTrimmedString } from './parse.js';
import type * as API from '../../../contracts/lib/linear/mapping.js';

type Slice = ReturnType<typeof API.setStoredLinearMapping>;
type MappingInput = { defaultProjectPath?: unknown; teamProjectPaths?: unknown };
type MappingDocument = MappingInput & { workspaces?: unknown };
const normalize = binding<(doc: MappingDocument | undefined, key: string, input?: MappingInput) => Record<string, Slice>>('linear.mapping');
export class LinearMappingError extends Error {
  constructor(message: string, public code: 'INVALID' | 'MALFORMED') {
    super(message);
    this.name = 'LinearMappingError';
  }
}
export const getLinearMappingFilePath = () => path.join(path.dirname(getLinearAuthFilePath()), 'linear-mapping.json');
function mapping(input?: MappingInput) {
  const file = getLinearMappingFilePath();
  let doc: MappingDocument | undefined;
  try {
    const text = fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim();
    if (text) {
      const parsed: unknown = JSON.parse(text);
      if (!isPlainObject(parsed)) throw new TypeError();
      doc = parsed;
    }
  } catch { throw new LinearMappingError('Linear mapping file is malformed', 'MALFORMED'); }
  const key = readTrimmedString(getLinearAuth()?.workspaceId) || '__unscoped__';
  const workspaces = normalize(doc, key, input);
  if (input) writeJsonFile(file, { workspaces });
  return workspaces[key] || { defaultProjectPath: null, teamProjectPaths: {} };
}
export const readStoredLinearMapping: typeof API.readStoredLinearMapping = () => mapping();
export const setStoredLinearMapping: typeof API.setStoredLinearMapping = input => {
  if (!isPlainObject(input)) throw new LinearMappingError('Mapping body must be an object', 'INVALID');
  return mapping(input);
};
export const mergeLinearMappingView = binding<typeof API.mergeLinearMappingView>('linear.view');

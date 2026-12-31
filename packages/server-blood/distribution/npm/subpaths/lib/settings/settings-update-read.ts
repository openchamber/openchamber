import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isPlainObject } from '../shared/guards.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { withSettingsFileLock } from './settings-lock.js';
import { publishSettingsFile } from './settings-publication.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';

function readDocument(file: string) {
  const message = `Could not read ${basename(file)}; the change was not saved`;
  let doc;
  try {
    doc = parseJsonFileText(readFileSync(file, 'utf8'));
  } catch (cause) {
    if (isMissingFileError(cause)) return {};
    throw new Error(message, { cause });
  }
  if (!isPlainObject(doc)) throw new Error(message);
  return doc;
}

export function updateRawSettingsFile(
  file: string, update: (doc: SettingsDocument) => boolean | void,
  options?: Parameters<typeof publishSettingsFile>[2],
) {
  return withSettingsFileLock(file, async () => {
    const doc = readDocument(file);
    if (update(doc) !== false) await publishSettingsFile(file, JSON.stringify(doc, null, 2), options);
  });
}

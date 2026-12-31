import type { JsonValue } from '../shared/json-values.js';
import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { getLinearAuth, getLinearAuthFilePath, getLinearSessionCommentsEnabled } from './auth.js';
import { createLinearIssueComment } from './issues.js';
import { writeJsonFile } from './json-file.js';
import { readTrimmedString as trim, isPlainObject } from './parse.js';
import { buildSessionOpenUrl, buildSessionStatusComment, isPublicSessionOrigin, readSessionOrigin } from '../trackers/session-origin.js';
import type * as API from '../../../contracts/lib/linear/status.js';
export { buildSessionOpenUrl as buildLinearSessionOpenUrl, buildSessionStatusComment as buildLinearSessionStatusComment,
  isPublicSessionOrigin, readSessionOrigin };

export class LinearSessionStatusError extends Error {
  constructor(message: string, public code: string) { super(message); this.name = 'LinearSessionStatusError'; }
}
type Post = typeof API.postLinearSessionStatus;
type Entry = { issueIdentifier: string; sessionOrigin: string; organizationId: string | null };
const inflight = new Map<string, ReturnType<Post>>();
const normalize = binding<(rows: JsonValue, read: typeof readSessionOrigin) => Record<string, Entry>>('linear.records');
const prepare = binding<(input: Parameters<Post>[0], rows: Record<string, Entry>, read: typeof readSessionOrigin, check: typeof isPublicSessionOrigin,
  account: typeof getLinearAuth) => Entry | { skipped: string } | null>('linear.prepare');
export const pruneSessionStatusRecords = binding<typeof API.pruneSessionStatusRecords>('linear.prune');
const file = () => path.join(path.dirname(getLinearAuthFilePath()), 'linear-session-status.json');
function read() {
  const target = file();
  let data: JsonValue;
  try {
    const text = fs.existsSync(target) && fs.readFileSync(target, 'utf8').trim();
    data = text ? JSON.parse(text) : {};
    if (!isPlainObject(data)) throw new TypeError();
  } catch { throw new LinearSessionStatusError('Linear session status file is malformed', 'MALFORMED'); }
  return normalize(data, readSessionOrigin);
}
async function post(input: Parameters<Post>[0], kind: string, sessionId: string): ReturnType<Post> {
  if (!sessionId || !['started', 'completed', 'failure'].includes(kind)) throw new LinearSessionStatusError('kind and sessionId are required', 'INVALID');
  if (!getLinearAuth()) return { connected: false };
  if (!getLinearSessionCommentsEnabled()) return { connected: true, posted: false, skipped: 'disabled' };
  const rows = read();
  const next = prepare(input, rows, readSessionOrigin, isPublicSessionOrigin, getLinearAuth);
  if (!next) throw new LinearSessionStatusError('issueIdentifier is required', 'INVALID');
  if ('skipped' in next) return { connected: true, posted: false, ...next };
  const sessionUrl = buildSessionOpenUrl(sessionId, next.sessionOrigin);
  const body = buildSessionStatusComment({ kind, sessionUrl });
  const result = await createLinearIssueComment({ issueId: next.issueIdentifier, body, organizationId: next.organizationId || '' });
  if (result.connected === false) return { connected: false };
  if (!result.comment) return { connected: true, posted: false, skipped: 'issue-not-found' };
  rows[sessionId] = next;
  writeJsonFile(file(), pruneSessionStatusRecords(rows));
  return { connected: true, posted: true, commentId: result.comment.id };
}
export const postLinearSessionStatus: Post = async input => {
  const kind = trim(input?.kind);
  const sessionId = trim(input?.sessionId);
  const key = `${sessionId}:${kind}`;
  const promise = inflight.get(key) ?? post(input, kind, sessionId).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
};

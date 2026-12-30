import { isPlainObject, isString } from './validation.js';
import type { createGitLabClient } from './client.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

type Client = ReturnType<typeof createGitLabClient>;
type DraftNote = JsonObject & { id: number; note: string };
type DraftNotes = { notes: DraftNote[]; canDraft?: false };
type ReviewSupport = { canRequestChanges?: false };

const isObject = (value: unknown): value is Record<string, unknown> => isPlainObject(value);
const isMissingEndpoint = (cause: unknown) => cause instanceof Error && isObject(cause.cause) && cause.cause.missingEndpoint === true;

export const TOO_MANY_FILES = 'GitLab merge request has more changed files than OpenChamber reads';

// external: https://docs.gitlab.com/api/merge_requests/#retrieve-merge-request-changes GitLab before 15.7 lists a merge request's files only here. Without `access_raw_diffs` it blanks the hunks past 100 files or 5000 lines, and it marks a list it cut off with a `+` in `changes_count`.
export const readChangesWithoutDiffs = async (client: Client, projectId: string, number: number, cause: unknown): Promise<JsonValue[] | null> => {
  if (!isMissingEndpoint(cause)) throw cause;
  const { body } = await client.MergeRequests.requester.get(`projects/${encodeURIComponent(projectId)}/merge_requests/${number}/changes`, { searchParams: { accessRawDiffs: true } });
  if (!isPlainObject(body) || !Array.isArray(body.changes)) return null;
  if (body.overflow === true || String(body.changes_count).endsWith('+')) throw new Error(TOO_MANY_FILES);
  return body.changes;
};

const isDraftNote = (note: JsonValue): note is DraftNote => isPlainObject(note) && Number.isInteger(note.id) && isString(note.note);

// external: https://docs.gitlab.com/api/draft_notes/ GitLab before 15.9 has no draft notes.
export const readDraftNotes = async (client: Client, projectId: string, number: number): Promise<DraftNotes> => {
  try {
    const notes = await client.MergeRequestDraftNotes.all(projectId, number);
    if (!Array.isArray(notes) || !notes.every(isDraftNote)) throw new Error('GitLab returned invalid draft notes');
    return { notes };
  } catch (error) {
    if (isMissingEndpoint(error)) return { notes: [], canDraft: false };
    throw error;
  }
};

// external: https://gitlab.com/gitlab-org/gitlab/-/blob/v18.9.0-ee/app/graphql/types/mutation_type.rb#L112 mergeRequestRequestChanges first ships in GitLab 18.9.
export const readReviewSupport = async (client: Client): Promise<ReviewSupport> => {
  try {
    const { body } = await client.MergeRequests.requester.get('version');
    const version = isPlainObject(body) && isString(body.version) ? /^(\d+)\.(\d+)/.exec(body.version) : null;
    if (!version) return {};
    const [major, minor] = [Number(version[1]), Number(version[2])];
    return major < 18 || (major === 18 && minor < 9) ? { canRequestChanges: false } : {};
  } catch {
    return {};
  }
};

import { isBoolean as boolean, isRecord, isString } from '../shared/guards.js';

export const PROJECT_CONTEXT_VERSION = 2;
export const PROJECT_NOTE_BODY_MAX_LENGTH = 3000;
export const PROJECT_NOTE_MAX_ITEMS = 200;
export const PROJECT_TODO_TEXT_MAX_LENGTH = 1000;
export const PROJECT_TODO_MAX_ITEMS = 500;
export const PROJECT_PLAN_TITLE_MAX_LENGTH = 160;
export const PROJECT_PLAN_BODY_MAX_LENGTH = 200_000;
export const PROJECT_PLAN_MAX_ITEMS = 500;
export const NOTES_TODOS_STORE_LOCAL = 'local';
export const NOTES_TODOS_STORE_REPOSITORY = 'repository';
export const MALFORMED_NOTES_TODOS_FILE = 'MALFORMED_NOTES_TODOS_FILE';
export const PROJECT_ID_PATTERN = /^[a-zA-Z0-9._:-]+$/;
export const PLAN_FILE_PATTERN = /^[a-zA-Z0-9._-]+\.md$/;
export const isContextInput = (value: unknown) => isRecord(value);
export const isNoteInput = (value: unknown) => isRecord(value);
export const isTodoInput = (value: unknown) => isRecord(value);
export const isPlanInput = (value: unknown) => isRecord(value);
export const isOriginInput = (value: unknown) => isRecord(value);
export const isSessionInput = (value: unknown) => isRecord(value);
export const isSessionMapInput = (value: unknown) => isRecord(value);
export const isText = (value: unknown) => isString(value);
export const isBoolean = (value: unknown) => boolean(value);
export const isTimestamp = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
export const hasErrorCode = (value: unknown) => value !== null &&
  (typeof value === 'object' || typeof value === 'function') && 'code' in value;
export const isNoteSource = (value: unknown) => value === 'manual' || value === 'selection' || value === 'agent';
export const sharedPlansUnavailable = (error: Error) => ({ dir: null, plans: [], error: error.message });

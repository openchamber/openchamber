import { isPlainObject, isString } from '../shared/guards.js';

export const isAgentOptions = (value: unknown) => isPlainObject(value);
export const isWorkflowSchema = (value: unknown) => isPlainObject(value);
export const isAnswerWrapper = (value: unknown) => isPlainObject(value);
export const isWorkflowText = (value: unknown) => isString(value);
const has = <Key extends string>(key: Key) => (value: unknown): value is Partial<Record<Key, Parameters<typeof String>[0]>> => value != null && key in Object(value);
export const hasErrorCode = has('code');
export const hasErrorStatus = has('status');
export const hasErrorMessage = has('message');

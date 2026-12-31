import { binding } from '../../native.js';
import { isPlainObject, isString } from './validation.js';
import type { GitLabUser } from '../../../contracts/lib/gitlab/user.js';

export type { GitLabUser };
const parse = binding<(value: unknown, plain: boolean, string: typeof isString) => GitLabUser>('git.labUser');
export function parseGitLabUser(payload: unknown) {
  return parse(payload, isPlainObject(payload), isString);
}

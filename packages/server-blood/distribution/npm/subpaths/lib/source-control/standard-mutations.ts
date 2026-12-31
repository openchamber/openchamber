import { binding } from '../../native.js';
import { digestMutationInput } from './mutation-executor.js';
import { reviewDraftEntries } from './review-position.js';
import { isSourceControlString } from './input-guards.js';
import type { StandardMutationInput } from '../../../contracts/lib/source-control/standard-mutations.js';
export type { StandardMutationInput };
type Api = typeof import('../../../contracts/lib/source-control/standard-mutations.js');
type Descriptor = Parameters<Api['createStandardMutations']>[0];
type Mutations = ReturnType<Api['createStandardMutations']>;
type Params = Parameters<Mutations['prepare']>[0];
type Routes = { [route: string]: string };
type Drafts = ReturnType<typeof reviewDraftEntries<string>>;
type HeadWrite = (key: string, input: Params['input'], context: Params['context']) => StandardMutationInput;
export const isThreadId = binding<Api['isThreadId']>('forges.threadId');
const fail = binding<(message: string) => never>('forges.standardFail');
type Field = Params['input'][string] | undefined;
const comment = binding<(descriptor: Descriptor, value: Field) => string>('forges.standardComment');
const routes = binding<(descriptor: Descriptor, drafts: Drafts) => Routes>('forges.standardRoutes');
const normalize = binding<(descriptor: Descriptor, args: Params, routes: Routes, drafts: Drafts,
  headWrite: HeadWrite) => StandardMutationInput>('forges.standardPrepare');
const trim = (value: Field) => isSourceControlString(value) ? value.trim() : '';
const write = binding<(...args: [...Parameters<HeadWrite>, typeof trim, typeof fail]) => StandardMutationInput>('forges.normalizeWrite');
const headWrite: HeadWrite = (key, input, context) => write(key, input, context, trim, fail);
export const createStandardMutations: Api['createStandardMutations'] = descriptor => {
  const drafts = reviewDraftEntries({
    commentText: value => comment(descriptor, value), fail,
    fileComments: descriptor.capabilities.reviewDrafts?.fileComments === true,
  });
  const entries = routes(descriptor, drafts);
  return Object.freeze<Mutations>({
    routes: Object.freeze(Object.keys(entries)),
    prepare(args) {
      const { actor, credential, route } = args;
      const input = normalize(descriptor, args, entries, drafts, headWrite);
      const kind = entries[route];
      return { kind, input, digest: target => digestMutationInput({ kind, actor, credential, target, ...input.digest }) };
    },
  });
};

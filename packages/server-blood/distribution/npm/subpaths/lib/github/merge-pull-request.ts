import { setTimeout } from 'node:timers/promises';
import { binding } from '../../native.js';
import { readClassicMergeRules } from './classic-merge-rules.js';
import { enableMergeWhenReady } from './merge-when-ready.js';
import { graphqlRejection, providerRejection } from './mutation-errors.js';

const dependencies = { readClassicMergeRules, enableMergeWhenReady, graphqlRejection, providerRejection, setTimeout };
type Merge = typeof import('../../../contracts/lib/github/merge-pull-request.js').mergePullRequest;
export const mergePullRequest = binding<(deps: typeof dependencies, ...input: Parameters<Merge>) => ReturnType<Merge>>(
  'github.mergePull',
).bind(null, dependencies);

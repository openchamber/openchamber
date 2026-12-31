import { z } from 'zod';
import { binding } from '../../native.js';

type Contract = typeof import('../../../contracts/lib/github/merge-when-ready.js');
const pull = z.object({
  id: z.string().min(1), state: z.enum(['OPEN', 'CLOSED', 'MERGED']), headRefOid: z.string(),
  mergeable: z.string(), mergeStateStatus: z.string(), isInMergeQueue: z.boolean(),
  autoMergeRequest: z.object({ enabledAt: z.string(), mergeMethod: z.string() }).nullable(),
});
const protocol = {
  waiting: z.object({ repository: z.object({ mergeQueue: z.object({ id: z.string() }).nullable(), pullRequest: pull }) }),
  enabled: z.object({ enablePullRequestAutoMerge: z.object({ pullRequest: z.object({
    isInMergeQueue: z.boolean().optional(), autoMergeRequest: z.object({ enabledAt: z.string().min(1) }).nullable(),
  }) }) }),
  read: `query($owner: String!, $repo: String!, $number: Int!, $base: String!) {
    repository(owner: $owner, name: $repo) {
      mergeQueue(branch: $base) { id }
      pullRequest(number: $number) {
        id state headRefOid mergeable mergeStateStatus isInMergeQueue
        autoMergeRequest { enabledAt mergeMethod }
      }
    }
  }`,
  enable: `mutation($id: ID!, $mergeMethod: PullRequestMergeMethod!, $sha: GitObjectID!) {
      enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $mergeMethod, expectedHeadOid: $sha }) {
        pullRequest { isInMergeQueue autoMergeRequest { enabledAt } }
      }
    }`,
  dequeue: `mutation($id: ID!) {
      dequeuePullRequest(input: { id: $id }) { mergeQueueEntry { id } }
    }`,
  disable: `mutation($id: ID!) {
      disablePullRequestAutoMerge(input: { pullRequestId: $id }) { pullRequest { autoMergeRequest { enabledAt } } }
    }`,
};

type Merge<K extends keyof Contract> = (wire: typeof protocol, ...args: Parameters<Contract[K]>) => ReturnType<Contract[K]>;
export const readWaitingMerge = binding<Merge<'readWaitingMerge'>>('github.waiting').bind(null, protocol);
export const enableMergeWhenReady = binding<Merge<'enableMergeWhenReady'>>('github.enable').bind(null, protocol);
export const cancelWaitingMerge = binding<Merge<'cancelWaitingMerge'>>('github.cancel').bind(null, protocol);

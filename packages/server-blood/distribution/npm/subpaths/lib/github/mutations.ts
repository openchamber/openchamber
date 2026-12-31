import { binding } from '../../native.js';
import { digestMutationInput } from '../source-control/mutation-executor.js';
import { changeRequestNetworkTarget } from '../source-control/repository-network.js';
import { reviewCommentPosition } from '../source-control/review-position.js';
import { mergePullRequest } from './merge-pull-request.js';
import * as errors from './mutation-errors.js';
import { cancelWaitingMerge, readWaitingMerge } from './merge-when-ready.js';
import * as changes from './mutations-change-request.js';
import * as kinds from './record-kinds.js';
import * as mappers from './mappers.js';
import { readPendingReview } from './review-draft.js';
import { ROUTE_OPERATIONS } from './mutation-routes.js';
import * as dismiss from './review-dismiss.js';
import * as items from './mutations-items.js';
import * as labels from './mutations-labels.js';
import * as threads from './review-thread-actions.js';
import { requireField } from './contracts.js';

const documents = {
  pending: `query($id: ID!) {
  node(id: $id) {
    __typename
    ... on PullRequestReviewComment { state viewerDidAuthor pullRequest { number repository { name owner { login } } } }
  }
}`,
  startReview: `mutation($pullRequestId: ID!, $commitOID: GitObjectID!) { addPullRequestReview(input: { pullRequestId: $pullRequestId, commitOID: $commitOID }) { pullRequestReview { id } } }`,
  addThread: `mutation($input: AddPullRequestReviewThreadInput!) { addPullRequestReviewThread(input: $input) { thread { id } } }`,
  editReview: `mutation($commentId: ID!, $body: String!) { updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $commentId, body: $body }) { pullRequestReviewComment { id } } }`,
  deleteReview: `mutation($commentId: ID!) { deletePullRequestReviewComment(input: { id: $commentId }) { clientMutationId } }`,
  discard: `mutation($id: ID!) { deletePullRequestReview(input: { pullRequestReviewId: $id }) { clientMutationId } }`,
  submit: `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) { submitPullRequestReview(input: { pullRequestReviewId: $id, event: $event, body: $body }) { pullRequestReview { state } } }`,
  discussion: `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    discussion(number: $number) { id number title body closed labels(first: 100) { nodes { id name } } }
  }
}`,
  comment: `query($id: ID!) {
  node(id: $id) {
    __typename
    ... on DiscussionComment { isAnswer body replyTo { id } discussion { number repository { name owner { login } } } }
  }
}`,
  addComment: `mutation($discussionId: ID!, $body: String!, $replyToId: ID) { addDiscussionComment(input: { discussionId: $discussionId, body: $body, replyToId: $replyToId }) { comment { id } } }`,
  close: `mutation($discussionId: ID!, $reason: DiscussionCloseReason!) { closeDiscussion(input: { discussionId: $discussionId, reason: $reason }) { discussion { closed } } }`,
  reopen: `mutation($discussionId: ID!) { reopenDiscussion(input: { discussionId: $discussionId }) { discussion { closed } } }`,
  title: `mutation($discussionId: ID!, $title: String!) { updateDiscussion(input: { discussionId: $discussionId, title: $title }) { discussion { id title } } }`,
  update: `mutation($discussionId: ID!, $title: String!, $body: String!) { updateDiscussion(input: { discussionId: $discussionId, title: $title, body: $body }) { discussion { id title body } } }`,
  mark: `mutation($id: ID!) { markDiscussionCommentAsAnswer(input: { id: $id }) { discussion { id } } }`,
  unmark: `mutation($id: ID!) { unmarkDiscussionCommentAsAnswer(input: { id: $id }) { discussion { id } } }`,
  addLabels: `mutation($id: ID!, $labelIds: [ID!]!) { addLabelsToLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId } }`,
  removeLabels: `mutation($id: ID!, $labelIds: [ID!]!) { removeLabelsFromLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId } }`,
  editComment: `mutation($commentId: ID!, $body: String!) { updateDiscussionComment(input: { commentId: $commentId, body: $body }) { comment { id body } } }`,
  deleteComment: `mutation($id: ID!) { deleteDiscussionComment(input: { id: $id }) { clientMutationId } }`,
  ready: `mutation($pullRequestId: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) {
    pullRequest {
      id
      isDraft
    }
  }
}`,
  draft: `mutation($pullRequestId: ID!) {
  convertPullRequestToDraft(input: { pullRequestId: $pullRequestId }) {
    pullRequest {
      id
      isDraft
    }
  }
}`,
};
const deps = { documents, digestMutationInput, changeRequestNetworkTarget, reviewCommentPosition,
  mergePullRequest, ...errors, cancelWaitingMerge, readWaitingMerge, ...changes, ...kinds, ...mappers,
  readPendingReview, ROUTE_OPERATIONS, ...dismiss, ...items, ...labels, ...threads, requireField };
type Create = typeof import('../../../contracts/lib/github/mutations.js').createGitHubMutations;
export const createGitHubMutations = binding<(wire: typeof deps, ...args: Parameters<Create>) => ReturnType<Create>>('github.mutations').bind(null, deps);

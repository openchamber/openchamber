import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { checkContextSchema, parseSummaryRefs, summarizeCheckContexts } from './pr-summaries.js';
import { DETAIL_COMMENT_LIMIT, DETAIL_QUERY, DETAIL_THREAD_COMMENT_LIMIT, DETAIL_THREADS_QUERY } from './detail-query.js';
import { readPullReviewSurface, readReferenceReviews } from './review-summaries.js';
import { referencesField } from './references.js';
import { readPullSideReads } from './pull-side-reads.js';
import { graphqlAliasesSchema, referenceDirectory } from './contracts.js';
import { parseReferenceLookup, repoKey } from './reference-links.js';
import { USER_PEOPLE_QUALIFIERS, searchTextNamesState } from './search-qualifiers.js';
import { itemAccessOf, pullAccessOf } from './viewer-access.js';

type API = typeof import('../../../contracts/lib/github/reference-search.js');
const states = z.enum(['open', 'closed', 'merged', 'all', 'unanswered']);
const people = z.enum(['any', 'assigned', 'created', 'reviewRequested']);
export const stateSchema = states.catch('open');
export const peopleSchema = people.catch('any');
export const readReferenceState: API['readReferenceState'] = value => stateSchema.parse(value);
export const readReferencePeople: API['readReferencePeople'] = value => peopleSchema.parse(value);
const required = z.string().min(1);
export const acrossContextSchema = z.strictObject({
  directory: z.string().trim().min(1), repositoryId: required, provider: z.literal('github'), instance: required,
  accountId: required, bindingRevision: z.number().int().nonnegative(), primaryRemote: required,
});
export const acrossRequestSchema = z.strictObject({
  contexts: z.array(acrossContextSchema), kind: z.enum(['issue', 'pull', 'discussion']),
  state: states.optional(), people: people.optional(), labels: z.array(z.string()).optional(),
  query: z.string().optional(), cursor: z.string().max(100_000).nullish(),
});
const position = z.strictObject({
  cursor: z.string().min(1).max(10_000).nullable(), offset: z.number().int().min(0).max(30),
  done: z.boolean(), total: z.number().int().nonnegative(),
});
const cursorSchema = z.strictObject({
  version: z.literal(2), scope: z.string().regex(/^[a-f0-9]{64}$/), searches: z.array(position).max(300),
});
const text = z.string().nullable();
const line = z.number().int().nullable();
const user = z.object({ login: z.string(), avatarUrl: text.optional() }).nullable();
const repository = z.object({ name: z.string(), owner: z.object({ login: z.string() }) });
const count = z.object({ totalCount: z.number().int() });
const common = {
  number: z.number().int().positive(), title: z.string(), url: z.string(), createdAt: text, updatedAt: text, body: text,
  author: user, labels: z.object({ nodes: z.array(z.object({ name: z.string(), color: text }).nullable()) }).nullable(),
  comments: count, repository,
};
const pullStates = z.enum(['OPEN', 'CLOSED', 'MERGED']);
const nodeSchema = z.discriminatedUnion('__typename', [
  z.object({ __typename: z.literal('Issue'), ...common, state: z.enum(['OPEN', 'CLOSED']), stateReason: text }),
  z.object({ __typename: z.literal('PullRequest'), ...common, state: pullStates, isDraft: z.boolean(),
    headRefName: z.string(), baseRefName: z.string(), headRefOid: z.string(), headRepository: z.object({
      name: z.string(), url: z.string(), sshUrl: text.optional(), owner: z.object({ login: z.string() }),
    }).nullable() }),
  z.object({ __typename: z.literal('Discussion'), ...common, closed: z.boolean(), stateReason: text,
    isAnswered: z.boolean().nullable(), locked: z.boolean(), upvoteCount: z.number().int(),
    category: z.object({ name: z.string(), emojiHTML: text.optional(), isAnswerable: z.boolean() }) }),
]);
const connection = <T extends z.ZodType>(item: T) => z.object({ nodes: z.array(item) });
const search = connection(z.unknown()).extend({ pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: text }) });
const searchSchema = z.object({ search: search.extend({ issueCount: z.number().int() }) });
const discussionSearch = z.object({ search: search.extend({ discussionCount: z.number().int() }) });
export const detailCommentSchema = z.object({
  databaseId: line.optional(), author: user, body: z.string(), createdAt: text, url: z.string(),
  viewerCanUpdate: z.boolean().optional(), viewerCanDelete: z.boolean().optional(),
});
const reply = detailCommentSchema.extend({ id: required });
const discussionDetail = z.object({ repository: z.object({ discussion: z.object({
  number: z.number().int(), body: z.string().optional(), locked: z.boolean(), viewerCanUpdate: z.boolean(),
  viewerCanClose: z.boolean(), viewerCanReopen: z.boolean(), category: z.object({ isAnswerable: z.boolean() }),
  comments: count.extend({ nodes: z.array(reply.extend({
    isAnswer: z.boolean(), viewerCanMarkAsAnswer: z.boolean(), viewerCanUnmarkAsAnswer: z.boolean(), replies: connection(reply),
  })) }),
}).nullable() }).nullable() });
const thread = z.object({
  id: required, isOutdated: z.boolean().optional(), isResolved: z.boolean(), viewerCanResolve: z.boolean(),
  viewerCanUnresolve: z.boolean(), viewerCanReply: z.boolean(), comments: connection(detailCommentSchema.extend({
    path: text, line, originalLine: line, startLine: line.optional(), originalStartLine: line.optional(), diffHunk: text.optional(),
  })),
});
const threadSchema = z.object({ repository: z.object({ pullRequest: z.object({ reviewThreads: connection(thread) }).nullable() }).nullable() });
const editable = { number: z.number().int(), body: z.string().optional(), viewerCanUpdate: z.boolean().optional() };
const comments = count.extend({ nodes: z.array(detailCommentSchema) });
const issue = z.object({
  __typename: z.literal('Issue'), ...editable,
  assignees: connection(z.object({ login: z.string(), avatarUrl: text.optional() })).optional(), comments,
});
const rollup = z.object({ contexts: connection(checkContextSchema) }).nullable();
const commit = z.object({ oid: z.string(), messageHeadline: z.string(), committedDate: text, url: text,
  author: z.object({ name: text, user }).nullable() });
const pull = z.object({
  __typename: z.literal('PullRequest'), ...editable, state: pullStates,
  reviewDecision: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED']).nullable(),
  headCommit: connection(z.object({ commit: z.object({ statusCheckRollup: rollup }) })),
  reviewRequests: connection(z.object({ requestedReviewer: z.object({
    __typename: z.string(), login: z.string().optional(), avatarUrl: text.optional(),
  }).nullable() })), additions: z.number().int(), deletions: z.number().int(), changedFiles: z.number().int(), comments,
  commits: count.extend({ nodes: z.array(z.object({ commit })) }),
  reviews: connection(z.object({ author: user, body: z.string(), state: z.string(), createdAt: text, url: z.string() })),
});
const detail = z.object({ repository: z.object({ viewerPermission: text.optional(),
  issueOrPullRequest: z.discriminatedUnion('__typename', [issue, pull]).nullable(),
}).nullable() });
const COMMON_FIELDS = `
  number
  title
  url
  createdAt
  updatedAt
  body
  author { login avatarUrl }
  labels(first: 100) { nodes { name color } }
  comments { totalCount }
  repository { name owner { login } }
`;

const REFERENCE_FRAGMENTS = `
fragment IssueReference on Issue {
  ${COMMON_FIELDS}
  state
  stateReason
}
fragment PullReference on PullRequest {
  ${COMMON_FIELDS}
  state
  isDraft
  headRefName
  baseRefName
  headRefOid
  headRepository { name url sshUrl owner { login } }
}
`;

const DISCUSSION_FRAGMENT = `
fragment DiscussionReference on Discussion {
  ${COMMON_FIELDS}
  closed
  stateReason
  isAnswered
  locked
  upvoteCount
  category { name emojiHTML isAnswerable }
}
`;


const DISCUSSION_DETAIL_QUERY = `
query DiscussionDetail($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    discussion(number: $number) {
      number
      body
      locked
      viewerCanUpdate
      viewerCanClose
      viewerCanReopen
      category { isAnswerable }
      comments(last: ${DETAIL_COMMENT_LIMIT}) {
        totalCount
        nodes {
          id
          author { login avatarUrl }
          body
          createdAt
          url
          isAnswer
          viewerCanMarkAsAnswer
          viewerCanUnmarkAsAnswer
          viewerCanUpdate
          viewerCanDelete
          replies(first: ${DETAIL_THREAD_COMMENT_LIMIT}) {
            nodes { id author { login avatarUrl } body createdAt url viewerCanUpdate viewerCanDelete }
          }
        }
      }
    }
  }
}
`;

const SEARCH_QUERY = `
query ReferenceSearch($q: String!, $first: Int!, $after: String) {
  search(type: ISSUE, query: $q, first: $first, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ...IssueReference
      ...PullReference
    }
  }
}
${REFERENCE_FRAGMENTS}
`;

const DISCUSSION_SEARCH_QUERY = `
query DiscussionSearch($q: String!, $first: Int!, $after: String) {
  search(type: DISCUSSION, query: $q, first: $first, after: $after) {
    discussionCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ...DiscussionReference
    }
  }
}
${DISCUSSION_FRAGMENT}
`;

const protocol = {
  acrossRequestSchema, cursorSchema, createHash, graphqlAliasesSchema, referenceDirectory, repoKey,
  nodeSchema, searchSchema, discussionSearch, parseSummaryRefs, parseReferenceLookup, searchTextNamesState,
  USER_PEOPLE_QUALIFIERS, DISCUSSION_FRAGMENT, REFERENCE_FRAGMENTS, SEARCH_QUERY, DISCUSSION_SEARCH_QUERY,
  labels: /(?:^|\s)labels?:("(?:[^"\\]|\\.)*"|\S+)/gi,
  stripQuotes: /^"|"$/g, unescape: /\\(.)/g, escape: /["\\]/g, stripTags: /<[^>]*>/g,
};
type Wire<K> = K extends (...args: infer Args) => infer Result ? (deps: typeof protocol, ...args: Args) => Result : never;
export const readReferencesAcrossRequest = binding<Wire<API['readReferencesAcrossRequest']>>('github.acrossRequest').bind(null, protocol);
export const mapReferencesAcross = binding<API['mapReferencesAcross']>('github.mapAcross');
export const reviewCommentExcerpt = binding<API['reviewCommentExcerpt']>('github.excerpt');
export const toReference = binding<Wire<API['toReference']>>('github.reference').bind(null, protocol);
export const readPullStatusRefs = binding<Wire<API['readPullStatusRefs']>>('github.statusRefs').bind(null, protocol);
export const labelSearchQualifiers = binding<Wire<API['labelSearchQualifiers']>>('github.labelQualifiers').bind(null, protocol);
export const buildReferenceSearchQuery = binding<Wire<API['buildReferenceSearchQuery']>>('github.searchQuery').bind(null, protocol);
export const searchGitHubReferences = binding<Wire<API['searchGitHubReferences']>>('github.search').bind(null, protocol);
const groupReaders = { ...protocol, searchGitHubReferences, mapReferencesAcross };
export const searchGitHubReferencesAcross = binding<(deps: typeof groupReaders) => API['searchGitHubReferencesAcross']>('github.groupReader')(groupReaders);
const details = { detail, discussionDetail, threadSchema, DETAIL_QUERY, DETAIL_THREADS_QUERY, DISCUSSION_DETAIL_QUERY,
  readReferenceReviews, readPullReviewSurface, referencesField, readPullSideReads, summarizeCheckContexts, itemAccessOf, pullAccessOf };
type Detail<K> = K extends (...args: infer Args) => infer Result ? (deps: typeof details, ...args: Args) => Result : never;
export const fetchReferenceDetail = binding<Detail<API['fetchReferenceDetail']>>('github.detail').bind(null, details);
export const fetchDiscussionDetail = binding<Detail<API['fetchDiscussionDetail']>>('github.discussionDetail').bind(null, details);

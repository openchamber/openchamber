import { z } from 'zod';
import { binding } from '../../native.js';

const layer = z.object({
  number: z.number().int(), title: z.string(), url: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']), isDraft: z.boolean(), headRefName: z.string(),
});
const stack = z.object({
  number: z.number().int(), baseRefName: z.string(),
  entries: z.object({ nodes: z.array(z.object({ position: z.number().int(), pullRequest: layer.nullable() })) }),
});
const response = z.object({
  repository: z.object({
    issueOrPullRequest: z.object({ __typename: z.string(), stack: stack.nullish() }).nullable(),
  }).nullable(),
});
const document = `
query PullStack($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    issueOrPullRequest(number: $number) {
      __typename
      ... on PullRequest {
        stack {
          number
          baseRefName
          entries(first: 50) {
            nodes { position pullRequest { number title url state isDraft headRefName } }
          }
        }
      }
    }
  }
}
`;

type Fetch = typeof import('../../../contracts/lib/github/pull-stack.js').fetchPullStack;
export const fetchPullStack = binding<(schema: typeof response, document: string, ...args: Parameters<Fetch>) => ReturnType<Fetch>>(
  'github.fetchPullStack',
).bind(null, response, document);

import { z } from 'zod';
import { binding } from '../../native.js';

const source = z.object({
  __typename: z.string(), number: z.number().int().optional(), title: z.string().optional(),
  url: z.string().optional(), repository: z.object({ nameWithOwner: z.string() }).nullish(),
});
const event = z.object({
  createdAt: z.string().nullish(), willCloseTarget: z.boolean().nullish(),
  actor: z.object({ login: z.string(), avatarUrl: z.string().nullish() }).nullish(), source: source.nullish(),
});
const timeline = z.object({ nodes: z.array(event.nullable().catch(null)).nullable() });
const schema = z.object({ repository: z.object({
  issueOrPullRequest: z.object({ timelineItems: timeline.optional() }).nullable(),
}).nullable() });
const selection = `timelineItems(itemTypes: [CROSS_REFERENCED_EVENT], last: 20) {
          nodes {
            ... on CrossReferencedEvent {
              createdAt
              willCloseTarget
              actor { login avatarUrl }
              source {
                __typename
                ... on Issue { number title url repository { nameWithOwner } }
                ... on PullRequest { number title url repository { nameWithOwner } }
              }
            }
          }
        }`;
const document = `
query ReferenceLinks($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    issueOrPullRequest(number: $number) {
      ... on Issue { ${selection} }
      ... on PullRequest { ${selection} }
    }
  }
}
`;

type Contract = typeof import('../../../contracts/lib/github/references.js');
type Query<K extends keyof Contract> = (response: typeof schema, document: string, ...args: Parameters<Contract[K]>) => ReturnType<Contract[K]>;
export const fetchReferenceLinks = binding<Query<'fetchReferenceLinks'>>('github.links').bind(null, schema, document);
export const referencesField = binding<Query<'referencesField'>>('github.referencesField').bind(null, schema, document);

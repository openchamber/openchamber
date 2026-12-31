import { binding } from '../../native.js';
export type * from '../../../contracts/lib/gitlab/context-extras.js';
type Api = typeof import('../../../contracts/lib/gitlab/context-extras.js');
type Read = Api['readReviewerStates'];
const stats = binding<(response: unknown) => Awaited<ReturnType<Api['readDiffStats']>>>('forges.labStats');
const states = binding<(rows: unknown, raw: Parameters<Read>[3], identity: Parameters<Read>[4]) =>
  Awaited<ReturnType<Read>>>('forges.labReviewers');
const query = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) {
    mergeRequest(iid: $iid) { diffStats { path additions deletions } }
  }
}`;
export const readDiffStats: Api['readDiffStats'] = async (client, project, number) => {
  try {
    const variables = { path: `${project.owner}/${project.name}`, iid: String(number) };
    return stats(await client.MergeRequests.requester.post('../graphql', { body: { query, variables } }));
  } catch { return null; }
};
export const readReviewerStates: Read = async (client, project, number, raw, identity) => {
  let rows: unknown;
  try { rows = await client.MergeRequests.showReviewers(project, number); }
  catch { return undefined; }
  return states(rows, raw, identity);
};

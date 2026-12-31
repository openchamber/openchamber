import { isRecord, isString } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import { clearLinearAuth, getLinearAuth, getLinearAuthByWorkspaceId } from './auth.js';
import { fetchLinearGraphql as graphql, getValidLinearAccessToken, type LinearGraphqlVariables } from './client.js';
import { isPlainObject as record, readTrimmedString as trim } from './parse.js';
import type { LinearIssue, LinearIssueLiveSummary, LinearWorkflowState, LinearIssueListOptions, LinearRawConnection, LinearRawIssue } from './issue-contracts.js';
import type * as API from '../../../contracts/lib/linear/issues.js';

export const parseLinearIssueRef = binding<typeof API.parseLinearIssueRef>('linear.ref');
const filter = binding<(options: LinearIssueListOptions) => LinearGraphqlVariables>('linear.filter');
const details = binding<(value: LinearRawIssue | null) => LinearIssue | null>('linear.details');
const page = binding<(value: LinearRawConnection | null) => Awaited<ReturnType<typeof API.listLinearIssues>>>('linear.page');
const live = binding<(value: LinearRawIssue | null) => LinearIssueLiveSummary | null>('linear.live');
const wanted = binding<(ids: readonly string[]) => string[]>('linear.wanted');
const states = binding<(team: { states?: unknown } | null) => LinearWorkflowState[]>('linear.states');

const related = `id identifier title url priority updatedAt state { id name type }
  assignee { name displayName avatarUrl } team { id key name }`;
const summary = `${related} labels { nodes { id name color } } parent { ${related} }
  children(first: 20) { nodes { state { type } } pageInfo { hasNextPage } }`;
const full = `${summary} subIssues: children(first: 100) { nodes { ${related} subIssueSortOrder } pageInfo { hasNextPage } }
  description comments(first: 50) { nodes { id body createdAt user { name displayName avatarUrl } } }`;
const connection = `nodes { ${summary} } pageInfo { hasNextPage endCursor }`;
const list = `query ListLinearIssues($first: Int!, $after: String, $filter: IssueFilter) {
  issues(first: $first, after: $after, filter: $filter, orderBy: updatedAt) { ${connection} } }`;
const search = `query SearchLinearIssues($term: String!, $first: Int!, $after: String, $filter: IssueFilter) {
  searchIssues(term: $term, first: $first, after: $after, filter: $filter) { ${connection} } }`;
const get = `query GetLinearIssue($id: String!) { issue(id: $id) { ${full} } }`;
const update = `mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success issue { ${full} } } }`;
const comment = 'mutation CommentCreate($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id } } }';
const workflow = 'query TeamWorkflowStates($id: String!) { team(id: $id) { states(first: 50) { nodes { id name type position } } } }';
const fields = 'identifier title state { name type }';

async function connected<T>(run: (token: string) => Promise<T>, workspace?: string | null): Promise<T | { connected: false }> {
  try {
    const token = await getValidLinearAccessToken(workspace);
    if (token) return await run(token);
  } catch (error) {
    if (!isRecord(error) || error.status !== 401) throw error;
    const account = workspace ? getLinearAuthByWorkspaceId(workspace) : getLinearAuth();
    clearLinearAuth(account?.workspaceId || workspace);
  }
  return { connected: false };
}
const load = async (token: string, id: string) => {
  const { issue } = await graphql(token, get, { id });
  return details(record(issue) ? issue : null);
};
export const getLinearIssue: typeof API.getLinearIssue = async value => {
  const id = parseLinearIssueRef(value)?.value || trim(value);
  if (!id) return { connected: true, issue: null };
  return connected(async token => ({ connected: true as const, issue: await load(token, id) }));
};
export const listLinearIssues: typeof API.listLinearIssues = async (options = {}) => connected(async token => {
  const ref = parseLinearIssueRef(trim(options.query));
  if (ref) {
    const issue = await load(token, ref.value);
    return { connected: true as const, issues: issue ? [issue] : [], cursor: null, hasMore: false };
  }
  const variables = filter(options);
  const data = await graphql(token, variables.term ? search : list, variables);
  const rows = variables.term ? data.searchIssues : data.issues;
  return page(record(rows) ? rows : null);
});
const missing = new Map<string, number>();
const key = (id: string) => `${getLinearAuth()?.workspaceId ?? ''}:${id}`;
export const getLinearIssueSummaries: typeof API.getLinearIssueSummaries = async (ids, { now = Date.now } = {}) => {
  const valid = wanted(ids);
  return connected(async token => {
    const asked = valid.filter(id => {
      const time = now();
      const name = key(id);
      const until = missing.get(name);
      if (until === undefined) return true;
      if (until > time) return false;
      missing.delete(name);
      return true;
    });
    const issues: LinearIssueLiveSummary[] = [];
    if (!asked.length) return { connected: true as const, issues };
    const variables = Object.fromEntries(asked.map((id, i) => [`v${i}`, id]));
    const args = asked.map((_, i) => `$v${i}: String!`).join(', ');
    const nodes = asked.map((_, i) => `i${i}: issue(id: $v${i}) { ${fields} }`).join('\n      ');
    try {
      const data = await graphql(token, `query LinearIssueSummaries(${args}) {\n      ${nodes}\n    }`, variables);
      return { connected: true as const, issues: asked.map((_, i) => {
        const node = data[`i${i}`];
        return live(record(node) ? node : null);
      }).filter(item => item !== null) };
    } catch (error) { if (!isRecord(error) || !error.userError) throw error; }
    for (let i = 0; i < asked.length; i += 4) {
      const batch = await Promise.all(asked.slice(i, i + 4).map(async id => {
        try {
          const { issue } = await graphql(token, `query LinearIssueSummary($id: String!) { issue(id: $id) { ${fields} } }`, { id });
          return live(record(issue) ? issue : null);
        }
        catch (error) {
          if (!isRecord(error) || !error.userError) throw error;
          missing.set(key(id), now() + 600000);
          return null;
        }
      }));
      issues.push(...batch.filter(item => item !== null));
    }
    return { connected: true as const, issues };
  });
};
const invalid = (message: string) => Object.assign(new Error(message), { code: 'INVALID' });
export const listLinearIssueStates: typeof API.listLinearIssueStates = async value => {
  const id = trim(value);
  if (!id) throw invalid('teamId is required');
  return connected(async token => {
    const { team } = await graphql(token, workflow, { id });
    return { connected: true as const, states: states(record(team) ? team : null) };
  });
};
export const updateLinearIssue: typeof API.updateLinearIssue = async (input = {}) => {
  const value = trim(input.id);
  const stateId = trim(input.stateId);
  if (!value || !stateId) throw invalid('id and stateId are required');
  const ref = parseLinearIssueRef(value);
  return connected(async token => {
    const id = ref?.kind === 'identifier' ? (await load(token, ref.value))?.id : ref?.value || value;
    const result = id && (await graphql(token, update, { id, input: { stateId } })).issueUpdate;
    return { connected: true as const, issue: record(result) && record(result.issue) ? details(result.issue) : null };
  });
};
export const createLinearIssueComment: typeof API.createLinearIssueComment = async ({ issueId, body, organizationId } = {}) => {
  const id = parseLinearIssueRef(issueId)?.value || trim(issueId);
  if (!id || !isString(body) || !body.trim()) return { connected: true, comment: null };
  return connected(async token => {
    const issue = await load(token, id);
    const result = issue && (await graphql(token, comment, { input: { issueId: issue.id, body } })).commentCreate;
    const created = record(result) && record(result.comment) && trim(result.comment.id);
    return { connected: true as const, comment: created ? { id: created } : null };
  }, organizationId);
};

import { binding } from '../../native.js';
import type { GitLabReferenceLink } from '../../../contracts/lib/gitlab/references.js';
export type { GitLabReferenceLink };
type Api = typeof import('../../../contracts/lib/gitlab/references.js');
const chronological = (a: GitLabReferenceLink, b: GitLabReferenceLink) =>
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
const references = binding<(...args: [...Parameters<Api['systemReferences']>, typeof chronological]) =>
  GitLabReferenceLink[]>('forges.references');
export const projectPath: Api['projectPath'] = (owner, name) => `${owner}/${name}`;
export const systemReferences: Api['systemReferences'] = (notes, url, path) => references(notes, url, path, chronological);
export const readIssueReferences: Api['readIssueReferences'] = async (client, project, number, url) => {
  try {
    const notes = await client.IssueNotes.all(project.id, number, { sort: 'desc', orderBy: 'created_at', perPage: 100, maxPages: 1 });
    return Array.isArray(notes) ? systemReferences(notes, url, projectPath(project.owner, project.name)) : [];
  } catch { return []; }
};
export const withReferences: Api['withReferences'] = (base, links) =>
  Object.assign({}, base, links.length ? { references: [...links] } : {});
export const withIssueReferences: Api['withIssueReferences'] = async (client, project, issue, number, url) =>
  withReferences(issue, await readIssueReferences(client, project, number, url));

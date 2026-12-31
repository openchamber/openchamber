import { binding } from '../../native.js';
import type { GiteaReferenceLink } from '../../../contracts/lib/gitea/references.js';
import type { JsonValue } from '../shared/json-values.js';
import { mapGiteaCommit } from './mappers.js';
export type { GiteaReferenceLink };
type Api = typeof import('../../../contracts/lib/gitea/references.js');
const chronological = (a: GiteaReferenceLink, b: GiteaReferenceLink) =>
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
const events = binding<(items: JsonValue[], order: typeof chronological) => GiteaReferenceLink[]>('forges.teaTimeline');
export const withReferences: Api['withReferences'] = (base, links) =>
  Object.assign({}, base, links.length ? { references: [...links] } : {});
export const readTimelineCommits: Api['readTimelineCommits'] = async (client, repo, number) => {
  const { items, hasMore } = await client.page(`${repo}/pulls/${number}/commits`, { files: false, verification: false }, { page: 1, limit: 50 });
  return { items: items.map(mapGiteaCommit).filter(item => item !== null).reverse(), complete: !hasMore };
};
export const readTimelineReferences: Api['readTimelineReferences'] = async (client, repo, number) => {
  const read = (page: number) => client.page(`${repo}/issues/${number}/timeline`, {}, { page, limit: 50 });
  const items: JsonValue[] = [];
  try {
    const first = await read(1);
    items.push(...first.items);
    if (first.hasMore && first.total) {
      const last = Math.ceil(first.total / 50);
      const pages = await Promise.all([last - 1, last].filter(page => page > 1).map(page => read(page).catch(() => null)));
      for (const page of pages) if (page) items.push(...page.items);
    }
  } catch { return []; }
  return events(items, chronological);
};
export const withIssueReferences: Api['withIssueReferences'] = async (client, repo, issue, number) =>
  withReferences(issue, await readTimelineReferences(client, repo, number));

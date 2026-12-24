import { retainedEntry } from './contracts.js';
import { parseReferenceLink } from './reference-links.js';
import { searchGitHubReferences } from './reference-search.js';

type SearchInput = Parameters<typeof searchGitHubReferences>[0];

export async function searchLinkedReference({ octokit, instance, link, kind, state, people }: Pick<SearchInput, 'octokit' | 'kind' | 'state' | 'people'> & {
  instance: string;
  link: string;
}) {
  const item = parseReferenceLink(link, instance);
  if (!item) return { connected: true, repo: null, items: [], cursor: null, hasMore: false, total: 0 };
  const owner = retainedEntry([item.owner], 0);
  const repo = retainedEntry([item.repo], 0);
  const page = await searchGitHubReferences({
    octokit, repos: [{ owner, repo, source: 'origin' }], kind, state, people, text: `#${item.number}`, cursor: null,
  });
  return { connected: true, repo: { owner, repo, url: `https://${instance}/${owner}/${repo}` }, ...page };
}

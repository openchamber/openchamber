import type { SkillsCatalogItem } from '@/lib/api/types';

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_HTTPS_PATTERN = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i;

const resolveGitHubRepo = (source: string): string | null => {
  const trimmed = source.trim();
  if (GITHUB_REPO_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const httpsMatch = trimmed.match(GITHUB_HTTPS_PATTERN);
  return httpsMatch ? httpsMatch[1] : null;
};

export const skillCatalogRepoUrl = (repoSource: string, subpath?: string): string | null => {
  const repo = resolveGitHubRepo(repoSource);
  if (!repo) {
    return null;
  }
  const repoUrl = `https://github.com/${repo}`;
  const trimmedSubpath = subpath?.trim().replace(/^\/+|\/+$/g, '') ?? '';
  return trimmedSubpath ? `${repoUrl}/tree/HEAD/${trimmedSubpath}` : repoUrl;
};

export const skillCatalogUrl = (item: SkillsCatalogItem): string | null => {
  const repoSource = item.repoSource.trim();
  if (!GITHUB_REPO_PATTERN.test(repoSource)) {
    return null;
  }
  const repoUrl = `https://github.com/${repoSource}`;
  const skillDir = item.skillDir.trim();
  return skillDir ? `${repoUrl}/tree/HEAD/${skillDir}` : repoUrl;
};

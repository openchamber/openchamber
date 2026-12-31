import { binding } from '../../native.js';

type Host = string | null | undefined;
const cloud = binding<(host: string) => string>('git.cloudName');
const base = binding<(host: string) => string>('git.apiBase');
const instance = binding<(host: string) => string>('git.apiInstance');
const normalize = (host: Host) => String(host ?? '').trim().toLowerCase().replace(/\.$/, '');

export function isGitHubEnterpriseCloudHost(host: Host) {
  return Boolean(cloud(normalize(host)));
}
export function gitHubApiBaseUrl(host: Host) {
  return base(normalize(host));
}
export function gitHubInstanceOfApiHost(host: Host) {
  return instance(normalize(host));
}
export function isGitHubSshUser(user: Host, host: Host) {
  const name = String(user ?? '').toLowerCase();
  return name === 'git' || (name !== '' && name === cloud(normalize(host)));
}
export function repositoryOfApiUrl<R extends { owner: string; repo: string }>(
  repositories: readonly R[], url: string, host: string,
) {
  const prefix = `${gitHubApiBaseUrl(host)}/repos/`;
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length).toLowerCase().split('/');
  if (path.length !== 2) return null;
  return repositories.find(r => r.owner.toLowerCase() === path[0] && r.repo.toLowerCase() === path[1]) ?? null;
}

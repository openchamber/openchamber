import { isExtensionTrackerId } from '@/lib/trackers/extension';
import type { TrackedThread, TrackedThreadKind, TrackedWorkItem } from './model';


export const repositoryThread = <Kind extends TrackedThreadKind>(
  kind: Kind,
  ref: { provider: string; instance: string; owner: string; repo: string; number: number },
): TrackedThread<Kind> => (
  { provider: ref.provider, instance: ref.instance, kind, owner: ref.owner, repo: ref.repo, number: ref.number }
);

export const workItem = (provider: string, identifier: string, instance?: string): TrackedWorkItem => (
  instance
    ? { provider, kind: 'work-item', identifier: identifier.toUpperCase(), instance }
    : { provider, kind: 'work-item', identifier: identifier.toUpperCase() }
);

export const linkedWorkItem = ({ provider, identifier, url, instance }: { provider: string; identifier: string; url: string; instance?: string }): TrackedWorkItem => {
  if (instance) return workItem(provider, identifier, instance);
  if (!isExtensionTrackerId(provider)) return workItem(provider, identifier);
  try {
    const parsed = new URL(url.trim());
    return workItem(provider, identifier, parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : undefined);
  } catch {
    return workItem(provider, identifier);
  }
};

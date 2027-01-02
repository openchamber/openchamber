import { runtimeFetch } from '@/lib/runtime-fetch';
import type { WalkthroughTarget } from './types';

export type WalkthroughLink = {
  id: string; access: 'pin' | 'public'; title: string; expiresAt: number;
  url: string; pin: string | null; locked: boolean;
};

export function publicationScope(directory: string, target: WalkthroughTarget) {
  if ('context' in target) {
    const { provider, instance, repositoryId } = target.context;
    const { sourceRepo, number } = target.source;
    return JSON.stringify([directory, 'pr', provider, instance, repositoryId, sourceRepo?.owner, sourceRepo?.repo, number]);
  }
  const source = target.source;
  switch (source.kind) {
    case 'commit': return JSON.stringify([directory, source.kind, source.hash]);
    case 'branch': return JSON.stringify([directory, source.kind, source.baseRef, source.headRef]);
    case 'working-tree': return JSON.stringify([directory, source.kind, source.scope]);
  }
}

export type PublicationPayload = {
  action: 'create' | 'read' | 'update' | 'revoke';
  id?: string;
  access?: 'pin' | 'public';
  hours?: number;
  title?: string | undefined;
  html?: string;
};

export async function publicationRequest(snapshot: { scope: string; current: () => boolean }, payload: PublicationPayload) {
  const response = await runtimeFetch('/api/openchamber/share-pages/walkthrough', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    isCurrentVisit: snapshot.current,
    body: JSON.stringify({ scope: snapshot.scope, ...payload }),
  });
  if (!response.ok) throw new Error(String(response.status));
  const data: { publication: WalkthroughLink | null } = await response.json();
  if (!snapshot.current() || data.publication === undefined) throw new Error();
  return data.publication;
}

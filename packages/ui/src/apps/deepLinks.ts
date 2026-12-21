
import { parseAccountLink, type AccountLink } from '@openchamber/account-core';

import { isLinkIdentifier } from '@/lib/router/messageFocus';
import { isGuestExtensionId } from '@/lib/guests/extension-id';

const DEEP_LINK_SCHEME = 'openchamber';

export type SessionsFilter = 'all' | 'attention' | 'recent';
export type ViewTarget = 'files' | 'mcp' | 'instances' | 'update';

export type DeepLinkIntent =
  | { type: 'session'; sessionId: string; directory?: string; messageId?: string; serverId?: string; instanceId?: string; workflowRunId?: string }
  | { type: 'tracker-item'; url: string; directory?: string; serverId?: string; instanceId?: string }
  | { type: 'workflow-run'; runId: string; directory: string; serverId?: string; instanceId?: string }
  | { type: 'extension'; guestId: string; serverId?: string; instanceId?: string }
  | { type: 'new-session'; directory?: string; projectId?: string; agent?: string; model?: string }
  | { type: 'sessions'; filter?: SessionsFilter }
  | { type: 'status' }
  | { type: 'settings'; section?: string; providerId?: string }
  | { type: 'changes'; path?: string; staged?: boolean }
  | { type: 'view'; target: ViewTarget }
  | { type: 'pages' }
  | { type: 'account-link'; link: AccountLink }
  | { type: 'account-api'; apiUrl: string | null; relayUrl: string | null };

const trimSlashes = (value: string): string => value.replace(/^\/+|\/+$/g, '');

const segmentsOf = (url: URL): string[] => {
  const pathSegments = trimSlashes(url.pathname).split('/').filter(Boolean);
  if (url.host) {
    return [url.host, ...pathSegments];
  }
  return pathSegments;
};

export function parseDeepLink(raw: string | null | undefined): DeepLinkIntent | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (url.protocol !== `${DEEP_LINK_SCHEME}:`) {
    return null;
  }

  const segments = segmentsOf(url);
  const route = (segments[0] ?? '').toLowerCase();
  const rest = segments.slice(1);
  const query = url.searchParams;

  switch (route) {
    case 'account-api': {
      if (query.has('off')) return { type: 'account-api', apiUrl: null, relayUrl: null };
      const apiUrl = query.get('url')?.trim() ?? '';
      return apiUrl ? { type: 'account-api', apiUrl, relayUrl: query.get('relay') } : null;
    }
    case 'add-device':
    case 'join-account': {
      const link = parseAccountLink(raw);
      return link ? { type: 'account-link', link } : null;
    }
    case 'session': {
      const sessionId = rest[0] || query.get('id') || '';
      if (!sessionId) {
        return null;
      }
      const messageId = query.get('message')?.trim() ?? '';
      const workflowRunId = query.get('workflowRun')?.trim() ?? '';
      const intent: Extract<DeepLinkIntent, { type: 'session' }> = { type: 'session', sessionId, directory: query.get('dir') ?? undefined };
      if (isLinkIdentifier(messageId)) intent.messageId = messageId;
      if (isLinkIdentifier(workflowRunId)) intent.workflowRunId = workflowRunId;
      return intent;
    }

    case 'workflow-run': {
      const runId = rest[0]?.trim() ?? '';
      const directory = query.get('dir')?.trim() ?? '';
      return runId && directory ? { type: 'workflow-run', runId, directory } : null;
    }

    case 'extension': {
      const guestId = rest[0]?.trim() ?? query.get('id')?.trim() ?? '';
      return isGuestExtensionId(guestId) ? { type: 'extension', guestId } : null;
    }

    case 'tracker-item': {
      const url = query.get('url')?.trim() ?? '';
      if (!url) {
        return null;
      }
      const intent: Extract<DeepLinkIntent, { type: 'tracker-item' }> = { type: 'tracker-item', url };
      const directory = query.get('dir')?.trim();
      if (directory) intent.directory = directory;
      return intent;
    }

    case 'new':
    case 'new-session':
      return {
        type: 'new-session',
        directory: query.get('dir') ?? undefined,
        projectId: query.get('project') ?? undefined,
        agent: query.get('agent') ?? undefined,
        model: query.get('model') ?? undefined,
      };

    case 'sessions': {
      const filter = query.get('filter');
      return {
        type: 'sessions',
        filter: filter === 'attention' || filter === 'recent' || filter === 'all' ? filter : undefined,
      };
    }

    case 'status':
      return { type: 'status' };

    case 'pages':
      return { type: 'pages' };

    case 'settings': {
      const section = rest[0] || query.get('section') || undefined;
      const provider = query.get('provider')?.trim();
      const intent: DeepLinkIntent = { type: 'settings', section };
      if (section === 'usage' && provider && /^[a-z0-9][a-z0-9-]{0,79}$/.test(provider)) {
        intent.providerId = provider;
      }
      return intent;
    }

    case 'changes':
      return {
        type: 'changes',
        path: rest.join('/') || query.get('path') || undefined,
        staged: query.get('staged') === 'true',
      };

    case 'view': {
      const target = (rest[0] || '').toLowerCase();
      if (target === 'changes') {
        return { type: 'changes' };
      }
      if (target === 'files' || target === 'mcp' || target === 'instances' || target === 'update') {
        return { type: 'view', target };
      }
      return null;
    }

    default:
      return null;
  }
}

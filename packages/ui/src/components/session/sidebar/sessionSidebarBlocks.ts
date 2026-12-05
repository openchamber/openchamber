import type { SessionSidebarWorkEntry } from './sessionSidebarRowModel';

export type SessionSidebarBlock =
  | { kind: 'pages'; pages: readonly { id: string; open: boolean }[] }
  | { kind: 'chats' }
  | { kind: 'pinned' }
  | { kind: 'work' }
  | { kind: 'custom'; id: string; name: string; entries: readonly SessionSidebarWorkEntry[]; hideWhenEmpty: boolean; preview: boolean; pending?: 'loading' | 'failed' }
  | SessionSidebarProjectGroup
  | { kind: 'projects'; excludedProjectIds?: ReadonlySet<string>; groups?: readonly SessionSidebarProjectGroup[] };

export type SessionSidebarProjectGroup = { kind: 'project-group'; id: string; name: string; projectIds: readonly string[]; hideWhenEmpty: boolean; preview: boolean };

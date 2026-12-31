import type { MachineIcon } from '../node-self/machine-icon.js';
import type { activityOf } from '../node-self/resources.js';
import type { NodeLiveStatus } from './host.js';
import type { NodeProjectEntry } from './project-report.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { SatelliteView } from './satellites.js';

export type NodeReach = 'checking' | 'online' | 'unreachable' | 'needs_update' | 'refused';

export interface NodeView {
  icon?: MachineIcon;
  id: string;
  linked: boolean;
  removal: 'pending' | null;
  name: string;
  serverId: string;
  source: string;
  routes: { kind: NodeRoute['kind']; label: string; url: string | null }[];
  auto: boolean;
  agents: boolean;
  showInSidebar: boolean;
  addedAt: string;
  lastSeenAt: string | null;
  last: NodeRecord['last'];
  reach: NodeReach;
  route: NodeRoute['kind'] | null;
  error: string | null;
  errorCode: string | null;
  running: number | null;
  activity: ReturnType<typeof activityOf>;
  slots: NodeLiveStatus['slots'] | null;
  models: string[] | null;
  projects: NodeProjectEntry[] | null;
  satellite: SatelliteView[];
  checkedAt: string | null;
}

export const routeLabel = (route: NodeRoute) => {
  switch (route.kind) {
    case 'direct': return new URL(route.url).host;
    case 'ssh': return `${route.destination} → 127.0.0.1:${route.port}`;
    case 'forward': return 'SSH';
    case 'relay': return `relay ${new URL(route.relayUrl).host}`;
  }
};

export const publicKind = (kind: NodeRoute['kind']) => (kind === 'forward' ? 'ssh' : kind);

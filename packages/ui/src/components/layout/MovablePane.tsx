import React from 'react';
import { createPortal } from 'react-dom';
import type { ContextZone } from '@/lib/workspace/zones';
import { useZoneHostsStore } from './zoneHosts';

type HostParent = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void };

export type PaneHost = ContextZone | 'sidebar';

export const MovablePane: React.FC<{ zone: PaneHost; children: React.ReactNode }> = ({ zone, children }) => {
  const [node] = React.useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });
  const host = useZoneHostsStore((state) => zone === 'sidebar' ? state.sidebarBody : state.body[zone]);

  React.useLayoutEffect(() => {
    const hosts = useZoneHostsStore.getState();
    const parent: HostParent | null = host ?? (zone === 'sidebar' ? hosts.sidebarBody : hosts.body[zone]);
    if (!parent) {
      node.remove();
      return;
    }
    if (node.parentElement === parent) return;
    const focused = document.activeElement;
    if (parent.moveBefore && parent.isConnected && node.isConnected) {
      parent.moveBefore(node, null);
    } else {
      parent.append(node);
    }
    if (focused instanceof HTMLElement && node.contains(focused) && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
    }
  }, [host, node, zone]);

  React.useLayoutEffect(() => () => node.remove(), [node]);

  return createPortal(children, node);
};

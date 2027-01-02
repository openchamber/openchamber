import { createContext } from 'react';
import { isPluginContextPanelMode, type PluginContextPanelMode } from '@/lib/surfaces/modes';

const ALL_BUILT_IN_MOBILE_WORKSPACE_TABS = ['status', 'changes', 'files', 'terminal', 'preview', 'notes'] as const;

export type BuiltInMobileWorkspaceTab = (typeof ALL_BUILT_IN_MOBILE_WORKSPACE_TABS)[number];

export type MobileWorkspaceTab = OrderedMobileWorkspaceTab | 'pages' | 'workflows' | 'lead';

export const MobileWorkspaceContext = createContext<MobileWorkspaceTab | null | undefined>(undefined);

type OrderedMobileWorkspaceTab = BuiltInMobileWorkspaceTab | PluginContextPanelMode;

const isBuiltInMobileWorkspaceTab = (id: string): id is BuiltInMobileWorkspaceTab =>
  (ALL_BUILT_IN_MOBILE_WORKSPACE_TABS as readonly string[]).includes(id);

const NO_EXTENSION_TABS: readonly PluginContextPanelMode[] = [];

export const orderMobileWorkspaceTabs = (
  order: readonly string[],
  extensions: readonly PluginContextPanelMode[] = NO_EXTENSION_TABS,
): OrderedMobileWorkspaceTab[] => {
  const known = (id: string): id is OrderedMobileWorkspaceTab => isBuiltInMobileWorkspaceTab(id)
    || (isPluginContextPanelMode(id) && extensions.includes(id));
  const ordered = order.filter(known).filter((id, index, all) => all.indexOf(id) === index);
  const builtIns = ALL_BUILT_IN_MOBILE_WORKSPACE_TABS;
  builtIns.forEach((id, index) => {
    if (ordered.includes(id)) return;
    const followers = builtIns.slice(index + 1)
      .map((next) => ordered.indexOf(next))
      .filter((position) => position >= 0);
    ordered.splice(followers.length > 0 ? Math.min(...followers) : ordered.length, 0, id);
  });
  for (const id of extensions) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  return ordered;
};

export const storedMobileWorkspaceTabOrder = (order: readonly string[], previous: readonly string[]): string[] => {
  const extensionsIn = (ids: readonly string[]) => ids.filter(isPluginContextPanelMode);
  const next: string[] = orderMobileWorkspaceTabs(order, extensionsIn(order));
  const absent = new Set(extensionsIn(previous).filter((id) => !next.includes(id)));
  if (absent.size === 0) return next;
  const following = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const id of previous) {
    if (next.includes(id)) anchor = id;
    else if (isPluginContextPanelMode(id) && absent.delete(id)) following.set(anchor, [...(following.get(anchor) ?? []), id]);
  }
  return [...(following.get(null) ?? []), ...next.flatMap((id) => [id, ...(following.get(id) ?? [])])];
};

export const shownMobileWorkspaceTabs = (
  order: readonly string[],
  hidden: readonly string[],
  extensions: readonly PluginContextPanelMode[] = NO_EXTENSION_TABS,
): OrderedMobileWorkspaceTab[] => {
  const all = orderMobileWorkspaceTabs(order, extensions);
  const shown = all.filter((id) => !hidden.includes(id));
  return shown.length > 0 ? shown : all;
};

export const stripMobileWorkspaceTabs = (
  order: readonly string[],
  hidden: readonly string[],
  active: MobileWorkspaceTab,
  extensions: readonly PluginContextPanelMode[] = NO_EXTENSION_TABS,
): MobileWorkspaceTab[] => {
  const shown = shownMobileWorkspaceTabs(order, hidden, extensions);
  if (shown.some((id) => id === active)) return shown;
  return orderMobileWorkspaceTabs(order, extensions).filter((id) => id === active || shown.includes(id));
};

export const withWorkflowsTab = (tabs: readonly MobileWorkspaceTab[]): MobileWorkspaceTab[] => {
  const next: MobileWorkspaceTab[] = tabs.filter((id) => id !== 'workflows');
  next.splice(Math.max(next.indexOf('pages'), next.indexOf('status')) + 1, 0, 'workflows');
  return next;
};

export const withReceivedPagesTab = (tabs: readonly MobileWorkspaceTab[]): MobileWorkspaceTab[] => {
  const next: MobileWorkspaceTab[] = tabs.filter((id) => id !== 'pages');
  next.splice(next.indexOf('status') + 1, 0, 'pages');
  return next;
};

export const withLeadTab = (tabs: readonly MobileWorkspaceTab[]): MobileWorkspaceTab[] => {
  const next: MobileWorkspaceTab[] = tabs.filter((id) => id !== 'lead');
  next.splice(Math.max(next.indexOf('status'), next.indexOf('pages'), next.indexOf('workflows')) + 1, 0, 'lead');
  return next;
};

export type MobileWorkspaceRequest =
  | { tab: Exclude<MobileWorkspaceTab, 'changes'>; closeSurface?: boolean }
  | { tab: 'changes'; commit?: { directory: string } };

type MobileWorkspaceOpener = (request: MobileWorkspaceRequest, revalidate?: () => Promise<void>) => void | Promise<boolean>;

let workspaceOpener: MobileWorkspaceOpener | null = null;
const openerListeners = new Set<() => void>();

export const isMobileWorkspaceOpenerReady = (): boolean => workspaceOpener !== null;

export const subscribeMobileWorkspaceOpener = (listener: () => void): (() => void) => {
  openerListeners.add(listener);
  return () => {
    openerListeners.delete(listener);
  };
};

export const connectMobileWorkspaceOpener = (opener: MobileWorkspaceOpener): (() => void) => {
  workspaceOpener = opener;
  for (const listener of [...openerListeners]) listener();
  return () => {
    if (workspaceOpener === opener) workspaceOpener = null;
  };
};

export type MobileUncover = (target: 'chat' | 'page' | 'workspace') => void;

let uncoverMobile: MobileUncover | null = null;

export const connectMobileUncover = (uncover: MobileUncover): (() => void) => {
  uncoverMobile = uncover;
  return () => {
    if (uncoverMobile === uncover) uncoverMobile = null;
  };
};

export const uncoverMobileTarget: MobileUncover = (target) => uncoverMobile?.(target);

export const openMobileWorkspace = (request: MobileWorkspaceRequest): boolean => {
  if (!workspaceOpener) return false;
  void workspaceOpener(request);
  return true;
};

export const openMobileWorkspaceAfterLeave = (request: MobileWorkspaceRequest, revalidate?: () => Promise<void>): Promise<boolean> | null => (
  workspaceOpener ? workspaceOpener(request, revalidate) ?? Promise.resolve(true) : null
);

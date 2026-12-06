import React from 'react';
import { create } from 'zustand';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { resolveSidebarGrouping, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';
import { clearSidebarFocus } from '@/components/session/sidebar/sections/sectionActions';
import { PROJECTS_CAPTION_COLLAPSE_KEY, sidebarSectionActivityKey, type SessionSidebarRowModel } from '@/components/session/sidebar/sessionSidebarRowModel';
import type { ProjectSection } from '@/components/session/sidebar/projects/sessionProjectRender';
import type { useSessionProjectViewState } from '@/components/session/sidebar/projects/useSessionProjectViewState';

type CheckoutReveal = {
  projectId: string;
  groupKey: string;
  isCurrentRuntime: () => boolean;
};

const useMachineCheckoutReveal = create<{ request: CheckoutReveal | null }>(() => ({ request: null }));

export const revealMachineCheckout = (projectId: string, directory: string): void => {
  const display = useSessionDisplayStore.getState();
  if (resolveSidebarGrouping(display) === 'time') display.setSidebarGrouping('project');
  if (display.projectDisplayMode === 'single') display.setSingleProjectId(projectId);
  clearSidebarFocus();
  useUIStore.getState().setSidebarOpen(true);
  useUIStore.getState().setSettingsDialogOpen(false);
  useMachineCheckoutReveal.setState({ request: { projectId, groupKey: `${projectId}:node:${directory}`, isCurrentRuntime: captureRuntimeInstance() } });
};

export const useOnMachineCheckoutReveal = (onReveal: () => void): void => {
  const handle = React.useRef(onReveal);
  handle.current = onReveal;
  React.useEffect(() => useMachineCheckoutReveal.subscribe(({ request }) => {
    if (request?.isCurrentRuntime()) handle.current();
  }), []);
};

type ProjectView = ReturnType<typeof useSessionProjectViewState>;

export const useRevealMachineCheckoutInTree = (
  sections: readonly ProjectSection[],
  projectGroups: ReadonlyMap<string, readonly string[]>,
  { collapsedActivities, collapsedGroups, collapsedProjects }: ProjectView['state'],
  { toggleProject, toggleGroup, setCollapsedActivities }: Pick<ProjectView['actions'], 'toggleProject' | 'toggleGroup' | 'setCollapsedActivities'>,
): void => {
  const request = useMachineCheckoutReveal((state) => state.request);
  React.useLayoutEffect(() => {
    if (!request?.isCurrentRuntime() || !sections.some(({ project }) => project.id === request.projectId)) return;
    const { projectId, groupKey } = request;
    const projectGroup = [...projectGroups].find(([, ids]) => ids.includes(projectId));
    const activityKey = projectGroup ? sidebarSectionActivityKey(projectGroup[0]) : PROJECTS_CAPTION_COLLAPSE_KEY;
    if (collapsedActivities.has(activityKey)) {
      setCollapsedActivities((previous) => new Set([...previous].filter((key) => key !== activityKey)));
    }
    if (collapsedProjects.has(projectId)) toggleProject(projectId);
    if (collapsedGroups.has(groupKey)) toggleGroup(groupKey);
  }, [request, sections, projectGroups, collapsedActivities, collapsedGroups, collapsedProjects, setCollapsedActivities, toggleGroup, toggleProject]);
};

export const useScrollToMachineCheckout = (
  model: SessionSidebarRowModel,
  scrollElement: HTMLElement | null,
  virtualizer: { scrollToIndex: (index: number, options: { align: 'center' }) => void },
): void => {
  const request = useMachineCheckoutReveal((state) => state.request);
  const index = request ? model.rowIndexByKey.get(`${request.groupKey}:header`) : undefined;
  const row = index === undefined ? undefined : model.rows[index];
  React.useEffect(() => {
    if (!request || !scrollElement || scrollElement.clientHeight === 0) return;
    if (request.isCurrentRuntime()) {
      if (index === undefined || row?.kind !== 'group-header' || row.collapsed) return;
      virtualizer.scrollToIndex(index, { align: 'center' });
    }
    useMachineCheckoutReveal.setState({ request: null });
  }, [request, index, row, scrollElement, virtualizer]);
};

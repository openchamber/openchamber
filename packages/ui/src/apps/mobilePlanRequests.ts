import { resolvePlanRequestOwner } from '@/hooks/useProjectContextOwner';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import type { ProjectRef } from '@/lib/projectContextApi';
import type { ViewedNodePlan } from '@/lib/viewedNodePlan';
import { useDirectoryStore } from '@/stores/useDirectoryStore';

export type MobilePlan = { id: string; title: string; projectRef: ProjectRef; nodePlan?: ViewedNodePlan };

export const subscribeMobilePlanRequests = (open: (plan: MobilePlan) => void) => subscribeOpenchamberEvents((event) => {
  if (event.type !== 'plan-open-request') return;
  if (event.nodePlan && event.directory && event.sessionId) {
    open({
      id: event.planId, title: event.title, projectRef: { id: event.projectId, path: event.directory },
      nodePlan: { ...event.nodePlan, directory: event.directory, sessionId: event.sessionId, title: event.title },
    });
    return;
  }
  const projectRef = resolvePlanRequestOwner(event.directory ?? useDirectoryStore.getState().currentDirectory, event.projectId);
  if (projectRef) open({ id: event.planId, title: event.title, projectRef });
});

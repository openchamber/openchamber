import { subscribeOpenchamberEvents, type ControlStreamSyncEvent } from '@/lib/openchamberEvents';
import { subscribeNodeToolView } from '@/lib/nodeToolView';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { reseedHostStatuses, seedGlobalSessionStatusFromHost } from './host-session-status-seed';
import { afterDelay } from '@/lib/timing/afterDelay';
import { shareAnswerToastFor, showShareAnswerToast } from './share-answer-toast';

export const subscribeControlStreamSync = (
  runtimeKey: string,
  apply: (event: ControlStreamSyncEvent) => void,
  showShareAnswer = showShareAnswerToast,
): (() => void) => {
  const machines = new Set<string>();
  const stopToolView = subscribeNodeToolView();
  let all = false;
  let cancel: (() => void) | undefined;
  const flush = () => {
    cancel = undefined;
    if (runtimeKey !== getRuntimeKey()) return;
    void reseedHostStatuses({ all, machines: new Set(machines) }).catch(() => undefined);
    machines.clear();
    all = false;
  };
  const unsubscribe = subscribeOpenchamberEvents((event) => {
    if (runtimeKey !== getRuntimeKey()) return;
    if (event.type === 'notification') {
      const shareAnswer = shareAnswerToastFor(event.payload);
      if (shareAnswer) showShareAnswer(shareAnswer);
    } else if (event.type === 'event-stream-ready') {
      useWorkflowRunsStore.getState().reloadLoaded();
      void seedGlobalSessionStatusFromHost().catch(() => undefined);
    } else if (event.type === 'session-statuses-ready') {
      if (event.nodeId) machines.add(event.nodeId);
      else all = true;
      cancel ??= afterDelay(50, flush);
    } else if (event.type === 'control-sync') {
      apply(event.event);
    }
  });
  return () => { cancel?.(); stopToolView(); unsubscribe(); };
};

import { afterEach, describe, expect, test } from 'bun:test';

import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { NotificationPayload, RuntimeAPIs } from '@/lib/api/types';
import { handleUiNotificationEvent } from './surface-notifications';

afterEach(() => registerRuntimeAPIs(null));

describe('handleUiNotificationEvent', () => {
  test('hands the run of a question without a session to the notification, so its click opens that run', () => {
    const sent: NotificationPayload[] = [];
    const unavailable = (): never => { throw new Error('not used here'); };
    const apis: RuntimeAPIs = {
      get runtime(): never { return unavailable(); },
      get terminal(): never { return unavailable(); },
      get git(): never { return unavailable(); },
      get settings(): never { return unavailable(); },
      get permissions(): never { return unavailable(); },
      get sourceControl(): never { return unavailable(); },
      get files(): never { return unavailable(); },
      notifications: { notifyAgentCompletion: async (payload?: NotificationPayload) => { if (payload) sent.push(payload); return true; }, canNotify: () => true },
    };
    registerRuntimeAPIs(apis);
    handleUiNotificationEvent({ kind: 'question', title: 'Input needed', tag: 'question-workflow-run:wf_1', directory: '/work/app', workflowRunId: 'wf_1' }, 'global');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ workflowRunId: 'wf_1', directory: '/work/app' });
  });
});

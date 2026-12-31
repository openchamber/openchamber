import { binding } from '../../native.js';
import { notificationTexts } from './template-locales.js';
import type { createGoalNotifier as Factory, GoalNotice } from '../../../contracts/lib/notifications/goal-notice.js';

type Dependencies = Parameters<typeof Factory>[0];
const stage = binding<(settings: Awaited<ReturnType<Dependencies['readSettings']>>, focused: () => boolean) =>
  boolean | null>('account.goalStage');
const notice = binding<(event: GoalNotice, labels: ReturnType<typeof notificationTexts>) =>
  Parameters<Dependencies['sendSettlePush']>[0]>('account.goalNotice');
export const createGoalNotifier: typeof Factory = ({
  readSettings, isWindowFocused, isSquadWorker, parentIdOf, showInOpenClients, sendSettlePush,
}) => async ({ sessionId, directory, status, goal }) => {
  const settings = await readSettings();
  const requireHidden = stage(settings, isWindowFocused);
  if (requireHidden === null || await isSquadWorker(sessionId, directory, null)) return;
  if (settings.notifyOnSubtasks === false && await parentIdOf(sessionId, directory, null) !== null) return;
  const push = notice({ sessionId, directory, status, goal }, notificationTexts(String(settings.locale ?? '')));
  if (settings.nativeNotificationsEnabled) {
    const { title, body, tag } = push;
    showInOpenClients({ title, body, tag, kind: 'goal', sessionId, directory, requireHidden });
  }
  await sendSettlePush(push);
};

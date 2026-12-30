import type { JsonValue, NotificationPayload } from './contracts.js';
import { notificationTexts } from './template-locales.js';

interface GoalSettings {
  locale?: JsonValue | undefined;
  notificationMode?: JsonValue | undefined;
  nativeNotificationsEnabled?: JsonValue | undefined;
  notifyOnCompletion?: JsonValue | undefined;
  notifyOnSubtasks?: JsonValue | undefined;
}

export interface GoalNotice {
  sessionId: string;
  directory?: string | undefined;
  status: 'complete' | 'budgetLimited' | 'blocked';
  goal?: { objective?: string; statusReason?: string } | null | undefined;
}

type GoalPushKind = 'goal_complete' | 'goal_budget' | 'goal_blocked';

interface GoalNoticeDependencies {
  readSettings: () => Promise<GoalSettings>;
  isWindowFocused: () => boolean;
  isSquadWorker: (sessionId: string, directory: string | undefined, spaceId: null) => Promise<boolean>;
  parentIdOf: (sessionId: string, directory: string | undefined, spaceId: null) => Promise<string | null | undefined>;
  showInOpenClients: (payload: NotificationPayload) => void;
  sendSettlePush: (notice: { sessionId: string; directory?: string | undefined; type: GoalPushKind; tag: string; title: string; body: string; scenarioTitle: string }) => Promise<void>;
}

const ROUTINE_REASONS = new Set(['verified by audit', 'reported by agent']);
const PRESENTATION = {
  complete: { type: 'goal_complete', title: 'goalCompleteTitle' },
  budgetLimited: { type: 'goal_budget', title: 'goalBudgetTitle' },
  blocked: { type: 'goal_blocked', title: 'goalBlockedTitle' },
} as const;

export const createGoalNotifier = ({ readSettings, isWindowFocused, isSquadWorker, parentIdOf, showInOpenClients, sendSettlePush }: GoalNoticeDependencies) => (
  async ({ sessionId, directory, status, goal }: GoalNotice) => {
    const settings = await readSettings();
    if (settings.notifyOnCompletion === false) return;
    const awayOnly = settings.notificationMode !== 'always';
    if (awayOnly && isWindowFocused()) return;
    if (await isSquadWorker(sessionId, directory, null)) return;
    if (settings.notifyOnSubtasks === false && await parentIdOf(sessionId, directory, null) !== null) return;
    const { type, title: titleField } = PRESENTATION[status];
    const title = notificationTexts(String(settings.locale ?? ''))[titleField];
    const reason = goal?.statusReason ?? '';
    const body = [(goal?.objective ?? '').slice(0, 140), ROUTINE_REASONS.has(reason) ? '' : reason]
      .filter(Boolean).join(' — ').slice(0, 240);
    const tag = `goal-${sessionId}`;
    if (settings.nativeNotificationsEnabled) {
      showInOpenClients({ title, body, tag, kind: 'goal', sessionId, directory, requireHidden: awayOnly });
    }
    await sendSettlePush({ sessionId, directory, type, tag, title, body, scenarioTitle: title });
  }
);

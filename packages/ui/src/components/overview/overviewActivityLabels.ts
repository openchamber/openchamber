import type { I18nKey } from '@/lib/i18n';
import type { OverviewActivity } from '@/lib/overview/overviewModel';

export const ACTIVITY_KEY = {
  running: 'overview.activity.running',
  subagent: 'overview.activity.subagent',
  shell: 'overview.activity.shell',
  image: 'overview.activity.image',
  video: 'chat.video.generating',
  pullRequest: 'sessions.sidebar.session.status.waitingOnPullRequest',
  extensionWait: 'sessions.sidebar.session.status.waitingOnExtension',
} satisfies Record<OverviewActivity, I18nKey>;

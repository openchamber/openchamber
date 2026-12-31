import { pullRequests } from '../../notification-texts.js';
import type { pullRequestNotificationTitle as Title } from '../../../contracts/lib/notifications/pull-request-locales.js';

export const pullRequestNotificationTitle: typeof Title = (locale, event) =>
  (pullRequests[locale as keyof typeof pullRequests] ?? pullRequests.en)[event];

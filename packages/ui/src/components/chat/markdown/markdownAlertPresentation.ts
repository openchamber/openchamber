import type { IconName } from '@/components/icon/icons';
import type { I18nKey } from '@/lib/i18n';
import type { MarkdownAlertKind } from './remarkAlerts';

export const alertIconName = {
  note: 'information',
  tip: 'lightbulb',
  important: 'feedback',
  warning: 'alert',
  caution: 'error-warning',
} satisfies Record<MarkdownAlertKind, IconName>;

export const alertTitleKey = {
  note: 'chat.markdown.alert.note',
  tip: 'chat.markdown.alert.tip',
  important: 'chat.markdown.alert.important',
  warning: 'chat.markdown.alert.warning',
  caution: 'chat.markdown.alert.caution',
} satisfies Record<MarkdownAlertKind, I18nKey>;

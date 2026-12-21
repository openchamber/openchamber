import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useI18n, type I18nKey } from '@/lib/i18n';
import type { BlockingRequestKinds } from '@/sync/global-blocking-requests';

const MARKS = [
  {
    kind: 'permission',
    enabled: 'hasPermission',
    icon: 'shield',
    labelKey: 'sessions.sidebar.session.status.permissionRequired',
  },
  {
    kind: 'form',
    enabled: 'hasForm',
    icon: 'question',
    labelKey: 'sessions.sidebar.session.status.questionPending',
  },
] as const satisfies ReadonlyArray<{
  kind: string;
  enabled: keyof BlockingRequestKinds;
  icon: IconName;
  labelKey: I18nKey;
}>;

export const SessionPendingMarks: React.FC<BlockingRequestKinds> = ({ hasPermission, hasForm }) => {
  const { t } = useI18n();
  if (!hasPermission && !hasForm) return null;

  return (
    <>
      {MARKS.filter((mark) => (mark.enabled === 'hasPermission' ? hasPermission : hasForm)).map((mark) => {
        const label = t(mark.labelKey);
        return (
          <span
            key={mark.kind}
            className="inline-flex shrink-0 items-center"
            aria-label={label}
            title={label}
            data-session-pending-mark={mark.kind}
          >
            <Icon name={mark.icon} className="size-3 text-status-warning" />
          </span>
        );
      })}
    </>
  );
};

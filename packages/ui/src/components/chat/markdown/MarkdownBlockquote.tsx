import type { Components } from 'streamdown';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { markdownAlertKind } from './remarkAlerts';
import { alertIconName, alertTitleKey } from './markdownAlertPresentation';

export const MarkdownBlockquote: NonNullable<Components['blockquote']> = ({ node, children, ...props }) => {
  const { t } = useI18n();
  const kind = markdownAlertKind(node?.properties.dataOcAlert);
  if (!kind) return <blockquote dir="auto" {...props}>{children}</blockquote>;
  return (
    <blockquote dir="auto" {...props}>
      <p data-oc-alert-title={kind.toUpperCase()}>
        <Icon name={alertIconName[kind]} className="size-4 shrink-0" />
        <span>{t(alertTitleKey[kind])}</span>
      </p>
      {children}
    </blockquote>
  );
};

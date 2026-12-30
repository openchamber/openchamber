import React from 'react';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';

const VERSION_SLOT = '\u0000';

interface VersionLineProps {
  labelKey:
    | 'aboutDialog.openChamberVersionLabel'
    | 'aboutDialog.openCodeVersionLabel'
    | 'settings.openchamber.about.native.serverOpenCodeVersion';
  version: string | null | undefined;
}

export const VersionLine: React.FC<VersionLineProps> = ({ labelKey, version }) => {
  const { t } = useI18n();
  if (version !== undefined) {
    return <p>{t(labelKey, { version: version ?? t('settings.openchamber.about.state.unknown') })}</p>;
  }
  const [before, after = ''] = t(labelKey, { version: VERSION_SLOT }).split(VERSION_SLOT);
  return (
    <p className="flex items-center justify-center">
      <span className="whitespace-pre">{before}</span>
      <Spinner className="size-3.5" />
      <span className="whitespace-pre">{after}</span>
    </p>
  );
};

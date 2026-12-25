import React from 'react';

import { Banner } from '@/components/ui/banner';
import { BusyButton } from '@/components/sections/BusyButton';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { loadGuestCatalog } from '@/lib/guests/load-catalog';
import { addGuestPluginToGlobalConfig, type OpenCodePluginNotice } from '@/lib/guests/opencode-plugin';
import type { InstalledGuest } from '@/lib/guests/types';

type OpenCodePluginBannerProps = {
  guest: InstalledGuest;
  notice: OpenCodePluginNotice;
  busy: boolean;
  onAdded: (path: string) => void;
};

export const OpenCodePluginBanner: React.FC<OpenCodePluginBannerProps> = ({ guest, notice, busy, onAdded }) => {
  const { t } = useI18n();
  const [adding, setAdding] = React.useState(false);

  if (notice.kind === 'added') {
    return <Banner tone="info">{t('settings.extensions.opencodePlugin.added', { path: notice.path })}</Banner>;
  }
  if (notice.kind === 'inGlobalConfig') {
    return <Banner tone="info">{t('settings.extensions.opencodePlugin.inGlobal', { path: notice.path })}</Banner>;
  }
  if (notice.kind === 'remote') {
    return <Banner tone="info">{t('settings.extensions.opencodePlugin.remote')}</Banner>;
  }

  const add = async () => {
    setAdding(true);
    const result = await addGuestPluginToGlobalConfig(guest);
    setAdding(false);
    if (!result.ok) {
      toast.error(result.reason
        ? t('settings.extensions.opencodePlugin.toast.failedReason', { reason: result.reason })
        : t('settings.extensions.opencodePlugin.toast.failed'));
      return;
    }
    onAdded(result.path);
    void loadGuestCatalog();
  };

  return (
    <Banner
      tone="info"
      action={(
        <BusyButton
          type="button"
          size="sm"
          busy={adding}
          disabled={busy}
          aria-label={t('settings.extensions.opencodePlugin.addToGlobal.aria', { name: guest.name })}
          onClick={() => void add()}
        >
          {t('settings.extensions.opencodePlugin.addToGlobal')}
        </BusyButton>
      )}
    >
      {notice.delivery === 'none'
        ? t('settings.extensions.opencodePlugin.external')
        : t('settings.extensions.opencodePlugin.ownConfig')}
    </Banner>
  );
};

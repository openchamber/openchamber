import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

import { useFileOpenInApps } from './useFileOpenInApps';

export const FileOpenInAppsMenuItems: React.FC<{
  Item: React.ElementType;
  Separator: React.ElementType;
  path: string | undefined;
  iconClassName?: string;
}> = ({ Item, Separator, path, iconClassName = 'size-4' }) => {
  const { t } = useI18n();
  const { openInApps, openInCacheStale, loadOpenInApps, openInDefaultApp, openInApp } = useFileOpenInApps();
  const itemClass = 'flex items-center gap-2';
  return (
    <>
      <Item className={itemClass} onClick={() => { if (path) openInDefaultApp(path); }}>
        <Icon name="external-link" className={iconClassName} />
        <span className="typography-ui-label text-foreground">{t('sidebarFilesTree.menu.openInDefaultApp')}</span>
      </Item>
      {openInApps.length > 0 ? <Separator /> : null}
      {openInApps.map((app) => (
        <Item key={app.id} className={itemClass} onClick={() => { if (path) void openInApp(app, path); }}>
          <Icon name={app.icon} className={iconClassName} />
          <span className="typography-ui-label text-foreground">{app.label}</span>
        </Item>
      ))}
      {openInCacheStale ? (
        <Item className={itemClass} onClick={() => void loadOpenInApps(true)}>
          <Icon name="refresh" className={iconClassName} />
          <span className="typography-ui-label text-foreground">{t('filesView.editor.refreshApps')}</span>
        </Item>
      ) : null}
    </>
  );
};

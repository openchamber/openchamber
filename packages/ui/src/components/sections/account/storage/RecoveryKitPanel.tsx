import React from 'react';

import { SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { usePendingWork } from '@/components/sections/usePendingWork';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';

export const RecoveryKitPanel: React.FC<{
  kit: string;
  kind: 'setup' | 'new-kit';
  email: string;
  busy: boolean;
  error: string | null;
  onConfirm: (check: string) => Promise<void>;
  onCancel: () => void;
}> = ({ kit, kind, email, busy, error, onConfirm, onCancel }) => {
  const { t, locale } = useI18n();
  const [check, setCheck] = React.useState('');
  const checkId = React.useId();
  const [confirming, trackConfirm] = usePendingWork();
  const groups = kit.split('-');
  const lines = [groups.slice(0, 5).join('-'), groups.slice(5).join('-')];

  const copy = async () => {
    const result = await copyTextToClipboard(kit);
    if (result.ok) toast.success(t('settings.account.storage.kit.copied'));
  };

  const download = () => {
    const text = t('settings.account.storage.kit.fileText', { email, date: new Date().toLocaleDateString(locale), kit });
    const link = document.createElement('a');
    link.href = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
    link.download = 'openchamber-recovery-kit.txt';
    link.click();
  };

  return (
    <div className="oc-tile-inset space-y-3 rounded-md p-3">
      <div className="space-y-1">
        <SettingsGroupTitle>{kind === 'setup' ? t('settings.account.storage.kit.title') : t('settings.account.storage.kit.newTitle')}</SettingsGroupTitle>
        <p className="typography-meta text-[var(--status-warning)]">{t('settings.account.storage.kit.description')}</p>
        {kind === 'new-kit' ? <p className="typography-meta text-muted-foreground">{t('settings.account.storage.kit.newDescription')}</p> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <code className="select-all rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-base leading-relaxed tracking-wider text-foreground">
          {lines.map((line) => <span key={line} className="block">{line}</span>)}
        </code>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void copy()}>
            <Icon name="file-copy" className="size-4" />
            {t('settings.account.storage.kit.copy')}
          </Button>
          <Button size="sm" variant="outline" onClick={download}>
            <Icon name="download" className="size-4" />
            {t('settings.account.storage.kit.download')}
          </Button>
        </div>
      </div>
      <form
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (check.trim()) trackConfirm(onConfirm(check.trim()));
        }}
      >
        <label htmlFor={checkId} className="typography-meta text-muted-foreground">{t('settings.account.storage.kit.checkLabel')}</label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={checkId}
            value={check}
            onChange={(event) => setCheck(event.target.value)}
            placeholder={t('settings.account.storage.kit.checkPlaceholder')}
            maxLength={8}
            autoComplete="off"
            spellCheck={false}
            className="w-28 font-mono uppercase tracking-widest"
          />
          <BusyButton size="sm" type="submit" busy={busy} pending={confirming} disabled={check.trim().length < 4}>{t('settings.account.storage.kit.confirm')}</BusyButton>
          <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={onCancel}>{t('settings.common.actions.cancel')}</Button>
        </div>
      </form>
      <p className="min-h-4 typography-meta text-[var(--status-error)]">{error}</p>
    </div>
  );
};

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';

export type HeaderDraft = {
  id: string;
  name: string;
  value: string;
};

export function RequestHeadersFields({ headers, saving, onHeadersChange, onAddHeader }: {
  headers: HeaderDraft[];
  saving: boolean;
  onHeadersChange: (headers: HeaderDraft[]) => void;
  onAddHeader: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <SettingsGroupTitle>{t('settings.remoteInstances.direct.headers.title')}</SettingsGroupTitle>
        <SettingsInfoHint>{t('settings.remoteInstances.direct.headers.description')}</SettingsInfoHint>
      </div>
      {headers.map((header) => (
        <div key={header.id} className="flex w-full gap-2">
          <Input className="h-8 font-mono text-xs" value={header.name} onChange={(event) => onHeadersChange(headers.map((item) => item.id === header.id ? { ...item, name: event.target.value } : item))} placeholder={t('settings.remoteInstances.direct.headers.field.namePlaceholder')} disabled={saving} />
          <Input className="h-8 font-mono text-xs" value={header.value} onChange={(event) => onHeadersChange(headers.map((item) => item.id === header.id ? { ...item, value: event.target.value } : item))} placeholder={t('settings.remoteInstances.direct.headers.field.valuePlaceholder')} type="password" disabled={saving} />
          <button type="button" onClick={() => onHeadersChange(headers.filter((item) => item.id !== header.id))} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--status-error-background)] hover:text-[var(--status-error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]" aria-label={t('settings.remoteInstances.direct.headers.removeAria')} disabled={saving}>
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="ghost" size="xs" className="!font-normal" onClick={onAddHeader} disabled={saving}>
        <Icon name="add" className="h-3.5 w-3.5" />
        {t('settings.remoteInstances.direct.headers.actions.add')}
      </Button>
    </div>
  );
}

interface DirectHostEditDialogProps {
  relayOnly: boolean;
  lastConnection: boolean;
  readLastConnection: () => Promise<boolean | null>;
  label: string;
  url: string;
  token: string;
  headers: HeaderDraft[];
  saving: boolean;
  error: string | null;
  onLabelChange: (value: string) => void;
  onUrlChange: (value: string) => void;
  onTokenChange: (value: string) => void;
  onHeadersChange: (headers: HeaderDraft[]) => void;
  onAddHeader: () => void;
  onClose: () => void;
  onSave: () => void;
  onRemove: () => Promise<void>;
}

export function DirectHostEditDialog({
  relayOnly, lastConnection, readLastConnection, label, url, token, headers, saving, error,
  onLabelChange, onUrlChange, onTokenChange, onHeadersChange, onAddHeader, onClose, onSave, onRemove,
}: DirectHostEditDialogProps) {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const confirmRemove = (last: boolean) => confirm({
    title: t('settings.remoteInstances.direct.removeTitle'),
    message: t(last ? 'settings.remoteInstances.direct.removeLastDescription' : 'settings.remoteInstances.direct.removeDescription'),
    action: t('settings.remoteInstances.sidebar.actions.remove'),
    destructive: true,
  });
  const askRemove = async () => {
    if (!await confirmRemove(lastConnection)) return;
    if (!lastConnection) {
      const last = await readLastConnection();
      if (last === null || (last && !await confirmRemove(true))) return;
    }
    await onRemove();
  };

  return (
    <>
      <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('desktopHostSwitcher.actions.edit')}</DialogTitle>
            <DialogDescription>{t('settings.remoteInstances.direct.description')}</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSave(); }}>
            <Input className="h-8" value={label} onChange={(event) => onLabelChange(event.target.value)} placeholder={t('settings.remoteInstances.direct.field.labelPlaceholder')} disabled={saving} autoFocus={relayOnly} />
            {relayOnly ? null : <>
            <Input className="h-8" value={url} onChange={(event) => onUrlChange(event.target.value)} placeholder={t('settings.remoteInstances.direct.field.urlPlaceholder')} disabled={saving} autoFocus />
            <Input className="h-8" value={token} onChange={(event) => onTokenChange(event.target.value)} placeholder={t('settings.remoteInstances.direct.field.tokenPlaceholder')} type="password" disabled={saving} />
            <RequestHeadersFields headers={headers} saving={saving} onHeadersChange={onHeadersChange} onAddHeader={onAddHeader} />
            </>}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="xs" className="me-auto !font-normal text-status-error/80 hover:bg-transparent hover:text-status-error" onClick={() => void askRemove()} disabled={saving}>
                <Icon name="delete-bin" className="h-3.5 w-3.5" />
                {t('settings.remoteInstances.sidebar.actions.remove')}
              </Button>
              <Button type="button" variant="outline" size="xs" className="!font-normal" onClick={onClose} disabled={saving}>{t('settings.common.actions.cancel')}</Button>
              <Button type="submit" size="xs" className="!font-normal" disabled={saving}>{t('settings.common.actions.saveChanges')}</Button>
            </div>
            {error ? <p role="alert" className="typography-meta text-[var(--status-error)]">{error}</p> : null}
          </form>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}

import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { WORKSTREAM_NAME_MAX } from '@/lib/workstreams';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { closeRenameWorkstream, renameWorkstream, useWorkstreamsUiStore } from './workstreamActions';

export const RenameWorkstreamDialog: React.FC = () => {
  const { t } = useI18n();
  const request = useWorkstreamsUiStore((state) => state.renameRequest);
  const workstream = useSessionDisplayStore((state) => (
    request ? state.workstreams.find((entry) => entry.id === request.id) ?? null : null
  ));
  const [name, setName] = React.useState('');
  const inputId = React.useId();
  React.useEffect(() => {
    if (request) setName(workstream?.name ?? '');
  }, [request, workstream?.name]);
  const trimmed = name.trim();
  const changed = Boolean(workstream && trimmed && trimmed !== workstream.name);
  const submit = (): void => {
    if (!request || !changed) return;
    renameWorkstream(request.id, trimmed);
    closeRenameWorkstream();
  };
  return (
    <Dialog open={request !== null && workstream !== null} onOpenChange={(open) => { if (!open) closeRenameWorkstream(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('sessions.sidebar.workstream.rename')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="typography-ui-label font-medium text-foreground">{t('sessions.sidebar.workstream.newName')}</label>
          <Input
            id={inputId}
            value={name}
            maxLength={WORKSTREAM_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={closeRenameWorkstream}>{t('sessions.sidebar.sections.cancel')}</Button>
          <Button onClick={submit} disabled={!changed}>{t('sessions.sidebar.workstream.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

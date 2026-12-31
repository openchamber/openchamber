import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { WORKSTREAM_NAME_MAX, type Workstream } from '@/lib/workstreams';
import { closeRenameWorkstream, renameWorkstream, useWorkstreamsUiStore } from './workstreamActions';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

type RenameRequest = { id: string };

const RenameWorkstreamDialogBody: React.FC<{ request: RenameRequest | null; workstream: Workstream | null }> = ({ request, workstream }) => {
  const { t } = useI18n();
  const [name, setName] = React.useState(workstream?.name ?? '');
  const inputId = React.useId();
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

export const RenameWorkstreamDialog: React.FC = () => {
  const request = useWorkstreamsUiStore((state) => state.renameRequest);
  const workstream = useSessionDisplayStore((state) => (
    request ? state.workstreams.find((entry) => entry.id === request.id) ?? null : null
  ));
  const key = request === null ? 'closed' : `${request.id}:${workstream?.name ?? ''}`;
  return <RenameWorkstreamDialogBody key={key} request={request} workstream={workstream} />;
};

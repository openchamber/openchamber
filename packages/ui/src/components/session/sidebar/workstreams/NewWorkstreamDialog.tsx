import React from 'react';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { WORKSTREAM_NAME_MAX } from '@/lib/workstreams';
import { setSessionWorkstream } from '@/sync/session-workstream-actions';
import { closeNewWorkstream, createWorkstream, deleteWorkstream, useWorkstreamsUiStore, type WorkstreamSessionTarget } from './workstreamActions';

type CreateRequest = { target: WorkstreamSessionTarget | null };

const NewWorkstreamDialogBody: React.FC<{ request: CreateRequest | null }> = ({ request }) => {
  const { t } = useI18n();
  const [name, setName] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const inputId = React.useId();
  const trimmed = name.trim();
  const submit = async (): Promise<void> => {
    if (!request || !trimmed || saving) return;
    const workstream = createWorkstream(trimmed);
    if (!workstream) return;
    setSaving(true);
    try {
      if (request.target) {
        const updated = await setSessionWorkstream(request.target.sessionId, request.target.directory, workstream.id);
        if (!updated) throw new Error('session changed runtime');
      }
      closeNewWorkstream();
    } catch {
      deleteWorkstream(workstream.id);
      toast.error(t('sessions.sidebar.workstream.assignFailed'));
      setSaving(false);
    }
  };
  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open && !saving) closeNewWorkstream(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('sessions.sidebar.workstream.newTitle')}</DialogTitle>
          <DialogDescription>{t('sessions.sidebar.workstream.newDescription')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="typography-ui-label font-medium text-foreground">{t('sessions.sidebar.workstream.newName')}</label>
          <Input
            id={inputId}
            value={name}
            maxLength={WORKSTREAM_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('sessions.sidebar.workstream.newPlaceholder')}
            autoFocus
          />
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={closeNewWorkstream} disabled={saving}>{t('sessions.sidebar.sections.cancel')}</Button>
          <Button onClick={() => { void submit(); }} disabled={!trimmed || saving}>
            {request?.target ? t('sessions.sidebar.workstream.createAndMove') : t('sessions.sidebar.workstream.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const NewWorkstreamDialog: React.FC = () => {
  const request = useWorkstreamsUiStore((state) => state.createRequest);
  const key = request === null ? 'closed' : request.target ? `target:${request.target.sessionId}:${request.target.directory}` : 'new';
  return <NewWorkstreamDialogBody key={key} request={request} />;
};

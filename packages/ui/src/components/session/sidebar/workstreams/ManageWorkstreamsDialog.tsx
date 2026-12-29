import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { WORKSTREAM_NAME_MAX, type Workstream } from '@/lib/workstreams';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { archiveWorkstream, closeManageWorkstreams, createWorkstream, deleteWorkstream, renameWorkstream, useWorkstreamsUiStore } from './workstreamActions';

const WorkstreamRow: React.FC<{ workstream: Workstream }> = ({ workstream }) => {
  const { t } = useI18n();
  const [name, setName] = React.useState(workstream.name);
  React.useEffect(() => setName(workstream.name), [workstream.name]);
  const trimmed = name.trim();
  const changed = trimmed.length > 0 && trimmed !== workstream.name;
  const save = (): void => {
    if (!changed) return;
    if (renameWorkstream(workstream.id, trimmed)) setName(trimmed);
  };
  return (
    <div className="flex items-center gap-1.5">
      <Input
        value={name}
        maxLength={WORKSTREAM_NAME_MAX}
        aria-label={t('sessions.sidebar.workstream.rename')}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            save();
          }
        }}
      />
      {changed ? (
        <Button variant="ghost" size="icon" aria-label={t('sessions.sidebar.workstream.save')} onClick={save}>
          <Icon name="check" className="size-4" />
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon"
        aria-label={t(workstream.archivedAt !== undefined ? 'sessions.sidebar.workstream.restore' : 'sessions.sidebar.workstream.archive')}
        onClick={() => archiveWorkstream(workstream.id, workstream.archivedAt === undefined)}
      >
        <Icon name={workstream.archivedAt !== undefined ? 'inbox-unarchive' : 'inbox-archive'} className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('sessions.sidebar.workstream.delete')}
        onClick={() => deleteWorkstream(workstream.id)}
      >
        <Icon name="delete-bin" className="size-4" />
      </Button>
    </div>
  );
};

export const ManageWorkstreamsDialog: React.FC = () => {
  const { t } = useI18n();
  const open = useWorkstreamsUiStore((state) => state.manageOpen);
  const workstreams = useSessionDisplayStore((state) => state.workstreams);
  const active = workstreams.filter((workstream) => workstream.archivedAt === undefined);
  const archived = workstreams.filter((workstream) => workstream.archivedAt !== undefined);
  const [newName, setNewName] = React.useState('');
  const trimmedNew = newName.trim();
  const create = (): void => {
    if (!trimmedNew) return;
    if (createWorkstream(trimmedNew)) setNewName('');
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) closeManageWorkstreams(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('sessions.sidebar.workstream.manageTitle')}</DialogTitle>
          <DialogDescription>{t('sessions.sidebar.workstream.manageDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          {workstreams.length === 0 ? (
            <p className="typography-meta text-muted-foreground">{t('sessions.sidebar.workstream.empty')}</p>
          ) : null}
          {active.map((workstream) => <WorkstreamRow key={workstream.id} workstream={workstream} />)}
          {archived.length > 0 ? (
            <div className="flex flex-col gap-2 border-t border-border pt-2">
              <span className="typography-micro text-muted-foreground">{t('sessions.sidebar.workstream.archived')}</span>
              {archived.map((workstream) => <WorkstreamRow key={workstream.id} workstream={workstream} />)}
            </div>
          ) : null}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); create(); }} className="flex items-center gap-1.5 border-t border-border pt-2">
          <Input
            value={newName}
            maxLength={WORKSTREAM_NAME_MAX}
            aria-label={t('sessions.sidebar.workstream.newName')}
            placeholder={t('sessions.sidebar.workstream.newPlaceholder')}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button variant="outline" size="sm" onClick={create} disabled={!trimmedNew}>
            <Icon name="add" className="size-3.5" />
            {t('sessions.sidebar.workstream.create')}
          </Button>
        </form>
        <DialogFooter>
          <Button onClick={closeManageWorkstreams}>{t('sessions.sidebar.workstream.close')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

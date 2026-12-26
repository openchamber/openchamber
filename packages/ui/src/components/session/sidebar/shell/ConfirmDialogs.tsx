import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CheckboxLabel } from '@/components/session/CheckboxLabel';
import { EmphasizedObject } from '@/components/session/EmphasizedObject';
import type { Session } from '@/lib/opencode/model';
import { useI18n } from '@/lib/i18n';

type SidebarConfirmDialogProps = {
  open: boolean;
  title: string;
  description: React.ReactNode;
  action: string;
  permanent: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  ask?: { showDeletionDialog: boolean; setShowDeletionDialog: (next: boolean) => void };
};

function SidebarConfirmDialog({ open, title, description, action, permanent, onClose, onConfirm, ask }: SidebarConfirmDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-w-sm gap-5">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="w-full sm:flex-wrap sm:items-center">
          {ask ? (
            <CheckboxLabel
              checked={!ask.showDeletionDialog}
              onChange={(never) => ask.setShowDeletionDialog(!never)}
              className="me-auto"
            >
              {t('sessions.sidebar.dialogs.neverAsk')}
            </CheckboxLabel>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>{t('sessions.sidebar.dialogs.cancel')}</Button>
            <Button variant={permanent ? 'destructive-confirm' : 'default'} onClick={() => void onConfirm()}>{action}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type DeleteSessionConfirmState = {
  session: Session;
  descendantIds: string[];
  archivedBucket: boolean;
} | null;

export function SessionDeleteConfirmDialog(props: {
  value: DeleteSessionConfirmState;
  setValue: (next: DeleteSessionConfirmState) => void;
  showDeletionDialog: boolean;
  setShowDeletionDialog: (next: boolean) => void;
  onConfirm: () => Promise<void> | void;
}): React.ReactNode {
  const { t } = useI18n();
  const { value, setValue, showDeletionDialog, setShowDeletionDialog, onConfirm } = props;
  const archived = value?.archivedBucket === true;
  const count = value?.descendantIds.length ?? 0;

  const describe = (sessionTitle: string): string => {
    if (count === 0) {
      return archived
        ? t('sessions.sidebar.dialogs.deleteSession.single', { sessionTitle })
        : t('sessions.sidebar.dialogs.archiveSession.single', { sessionTitle });
    }
    if (count === 1) {
      return archived
        ? t('sessions.sidebar.dialogs.deleteSession.withOneSubtask', { sessionTitle, count })
        : t('sessions.sidebar.dialogs.archiveSession.withOneSubtask', { sessionTitle, count });
    }
    return archived
      ? t('sessions.sidebar.dialogs.deleteSession.withManySubtasks', { sessionTitle, count })
      : t('sessions.sidebar.dialogs.archiveSession.withManySubtasks', { sessionTitle, count });
  };

  return (
    <SidebarConfirmDialog
      open={Boolean(value)}
      title={archived ? t('sessions.sidebar.dialogs.deleteSession.title') : t('sessions.sidebar.dialogs.archiveSession.title')}
      description={<EmphasizedObject name={value?.session.title || t('sessions.sidebar.session.untitled')} text={describe} />}
      action={archived ? t('sessions.sidebar.bulkActions.delete') : t('sessions.sidebar.bulkActions.archive')}
      permanent={archived}
      onClose={() => setValue(null)}
      onConfirm={onConfirm}
      ask={{ showDeletionDialog, setShowDeletionDialog }}
    />
  );
}

export type BulkDeleteSessionsConfirmState = {
  sessionIds: string[];
  sessionCount: number;
  archivedBucket: boolean;
} | null;

export function BulkSessionDeleteConfirmDialog(props: {
  value: BulkDeleteSessionsConfirmState;
  setValue: (next: BulkDeleteSessionsConfirmState) => void;
  showDeletionDialog: boolean;
  setShowDeletionDialog: (next: boolean) => void;
  onConfirm: () => Promise<void> | void;
}): React.ReactNode {
  const { t } = useI18n();
  const { value, setValue, showDeletionDialog, setShowDeletionDialog, onConfirm } = props;
  const archived = value?.archivedBucket === true;
  const n = value?.sessionCount ?? 0;
  const title = archived
    ? (n === 1
      ? t('sessions.sidebar.dialogs.deleteSession.title')
      : t('sessions.sidebar.dialogs.deleteSessions.title'))
    : (n === 1
      ? t('sessions.sidebar.dialogs.archiveSession.title')
      : t('sessions.sidebar.dialogs.archiveSessions.title'));
  const description = archived
    ? (n === 1
      ? t('sessions.sidebar.dialogs.deleteSessions.singleDescription', { count: n })
      : t('sessions.sidebar.dialogs.deleteSessions.pluralDescription', { count: n }))
    : (n === 1
      ? t('sessions.sidebar.dialogs.archiveSessions.singleDescription', { count: n })
      : t('sessions.sidebar.dialogs.archiveSessions.pluralDescription', { count: n }));

  return (
    <SidebarConfirmDialog
      open={Boolean(value)}
      title={title}
      description={description}
      action={archived ? t('sessions.sidebar.bulkActions.delete') : t('sessions.sidebar.bulkActions.archive')}
      permanent={archived}
      onClose={() => setValue(null)}
      onConfirm={onConfirm}
      ask={{ showDeletionDialog, setShowDeletionDialog }}
    />
  );
}

export type DeleteFolderConfirmState = {
  scopeKey: string;
  folderId: string;
  folderName: string;
  subFolderCount: number;
  sessionCount: number;
} | null;

export function FolderDeleteConfirmDialog(props: {
  value: DeleteFolderConfirmState;
  setValue: (next: DeleteFolderConfirmState) => void;
  onConfirm: () => void;
}): React.ReactNode {
  const { t } = useI18n();
  const { value, setValue, onConfirm } = props;
  const count = value?.subFolderCount ?? 0;

  const describe = (folderName: string): string => {
    if (count === 1) return t('sessions.sidebar.dialogs.deleteFolder.withOneSubfolder', { folderName, count });
    if (count > 1) return t('sessions.sidebar.dialogs.deleteFolder.withManySubfolders', { folderName, count });
    return value && value.sessionCount > 0
      ? t('sessions.sidebar.dialogs.deleteFolder.withContentsNoSubfolders', { folderName })
      : t('sessions.sidebar.dialogs.deleteFolder.single', { folderName });
  };

  return (
    <SidebarConfirmDialog
      open={Boolean(value)}
      title={t('sessions.sidebar.dialogs.deleteFolder.title')}
      description={<EmphasizedObject name={value?.folderName ?? ''} text={describe} />}
      action={t('sessions.sidebar.bulkActions.delete')}
      permanent
      onClose={() => setValue(null)}
      onConfirm={onConfirm}
    />
  );
}

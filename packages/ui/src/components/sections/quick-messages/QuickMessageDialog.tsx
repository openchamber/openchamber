import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ProseInput, ProseTextarea } from '@/components/ui/prose-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ProjectEntry } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { QUICK_MESSAGE_NAME_MAX, QUICK_MESSAGE_TEXT_MAX, type QuickMessage } from '@/lib/quickMessages';
import { projectName } from './projectName';

const ALL_PROJECTS = 'all';

const QuickMessageForm: React.FC<{
  message: QuickMessage | null;
  projects: readonly ProjectEntry[];
  onSave: (message: QuickMessage) => void;
  onClose: () => void;
}> = ({ message, projects, onSave, onClose }) => {
  const { t } = useI18n();
  const [name, setName] = React.useState(message?.name ?? '');
  const [text, setText] = React.useState(message?.text ?? '');
  const [scope, setScope] = React.useState(message?.projectId ?? ALL_PROJECTS);
  const canSave = name.trim().length > 0 && text.trim().length > 0;
  const scopes = [
    { value: ALL_PROJECTS, label: t('settings.quickMessages.scope.all') },
    ...projects.map((project) => ({ value: project.id, label: projectName(project) })),
  ];
  if (!scopes.some((entry) => entry.value === scope)) scopes.push({ value: scope, label: t('settings.quickMessages.scope.closed') });

  const save = () => {
    if (!canSave) return;
    onSave({
      id: message?.id ?? crypto.randomUUID(),
      name: name.trim(),
      text: text.trim(),
      ...(scope !== ALL_PROJECTS && { projectId: scope }),
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="typography-meta font-medium text-muted-foreground">{t('settings.quickMessages.field.name')}</span>
        <ProseInput autoFocus dir="auto" value={name} maxLength={QUICK_MESSAGE_NAME_MAX} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="typography-meta font-medium text-muted-foreground">{t('settings.quickMessages.field.text')}</span>
        <ProseTextarea
          dir="auto"
          rows={4}
          className="max-h-[40vh]"
          value={text}
          maxLength={QUICK_MESSAGE_TEXT_MAX}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
            event.preventDefault();
            save();
          }}
        />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="typography-meta font-medium text-muted-foreground">{t('settings.quickMessages.field.scope')}</span>
        <Select value={scope} onValueChange={(value) => { if (value) setScope(value); }}>
          <SelectTrigger className="w-full" aria-label={t('settings.quickMessages.field.scope')}>
            <SelectValue>{scopes.find((entry) => entry.value === scope)?.label}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {scopes.map((entry) => <SelectItem key={entry.value} value={entry.value}>{entry.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>{t('settings.common.actions.cancel')}</Button>
        <Button type="submit" disabled={!canSave}>{t('settings.quickMessages.save')}</Button>
      </DialogFooter>
    </form>
  );
};

export const QuickMessageDialog: React.FC<{
  editing: QuickMessage | 'new' | null;
  projects: readonly ProjectEntry[];
  onSave: (message: QuickMessage) => void;
  onClose: () => void;
}> = ({ editing, projects, onSave, onClose }) => {
  const { t } = useI18n();
  const message = editing === 'new' ? null : editing;
  return (
    <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {editing ? (
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t(message ? 'settings.quickMessages.editTitle' : 'settings.quickMessages.add')}</DialogTitle>
          </DialogHeader>
          <QuickMessageForm key={message?.id ?? 'new'} message={message} projects={projects} onSave={onSave} onClose={onClose} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
};

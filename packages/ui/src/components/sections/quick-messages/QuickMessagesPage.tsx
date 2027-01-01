import React from 'react';
import { DndContext, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { QuickMessageLine } from '@/components/chat/quickMessages/QuickMessageLine';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { QUICK_MESSAGES_MAX, type QuickMessage } from '@/lib/quickMessages';
import { cn } from '@/lib/utils';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { QuickMessageDialog } from './QuickMessageDialog';
import { projectName } from './projectName';

const RowAction: React.FC<{ icon: IconName; label: string; disabled?: boolean; destructive?: boolean; onClick: () => void }> = ({ icon, label, disabled, destructive, onClick }) => (
  <Button type="button" variant={destructive ? 'destructive' : 'ghost'} size="icon" className="shrink-0" disabled={disabled} aria-label={label} title={label} onClick={onClick}>
    <Icon name={icon} className="size-4" />
  </Button>
);

const QuickMessageRow: React.FC<{
  message: QuickMessage;
  scope: string;
  first: boolean;
  last: boolean;
  onMove: (step: number) => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ message, scope, first, last, onMove, onEdit, onDelete }) => {
  const { t } = useI18n();
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: message.id });
  const { name } = message;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('flex cursor-grab flex-wrap items-center gap-1 border-b border-edge py-3 last:border-b-0 @lg:flex-nowrap', isDragging && 'relative z-10 cursor-grabbing opacity-60')}
      {...listeners}
    >
      <div className="min-w-0 flex-1 basis-[70%] @lg:basis-0">
        <div dir="auto" className="break-words typography-ui-label text-foreground">{name}</div>
        <div dir="auto" className="line-clamp-3 whitespace-pre-wrap break-words typography-meta text-muted-foreground">{message.text}</div>
        <div className="typography-meta text-[var(--primary-text)]">{scope}</div>
      </div>
      <RowAction icon="arrow-up" label={t('settings.quickMessages.moveUp', { name })} disabled={first} onClick={() => onMove(-1)} />
      <RowAction icon="arrow-down" label={t('settings.quickMessages.moveDown', { name })} disabled={last} onClick={() => onMove(1)} />
      <RowAction icon="edit" label={t('settings.quickMessages.edit', { name })} onClick={onEdit} />
      <RowAction icon="delete-bin" label={t('settings.quickMessages.delete', { name })} destructive onClick={onDelete} />
    </li>
  );
};

export const QuickMessagesPage: React.FC = () => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const messages = useUIStore((state) => state.quickMessages);
  const setMessages = useUIStore((state) => state.setQuickMessages);
  const projects = useProjectsStore((state) => state.projects);
  const { confirm, dialog } = useConfirmDialog();
  const [editing, setEditing] = React.useState<QuickMessage | 'new' | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );

  const move = (from: number, to: number) => {
    if (from >= 0 && to >= 0 && to < messages.length) setMessages(arrayMove(messages, from, to));
  };
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) move(messages.findIndex((entry) => entry.id === active.id), messages.findIndex((entry) => entry.id === over.id));
  };
  const save = (message: QuickMessage) => {
    const current = useUIStore.getState().quickMessages;
    setMessages(current.some((entry) => entry.id === message.id)
      ? current.map((entry) => (entry.id === message.id ? message : entry))
      : [...current, message]);
    setEditing(null);
  };
  const remove = async (message: QuickMessage) => {
    const confirmed = await confirm({
      title: t('settings.quickMessages.deleteTitle'),
      message: t('settings.quickMessages.deleteDescription', { name: message.name }),
      object: message.name,
      action: t('settings.quickMessages.deleteAction'),
      destructive: true,
    });
    if (confirmed) setMessages(useUIStore.getState().quickMessages.filter((entry) => entry.id !== message.id));
  };
  const scopeOf = (projectId: string | undefined): string => {
    if (projectId === undefined) return t('settings.quickMessages.scope.all');
    const project = projects.find((entry) => entry.id === projectId);
    return project ? projectName(project) : t('settings.quickMessages.scope.closed');
  };

  return (
    <SettingsPageLayout title={t('settings.page.quickMessages.title')} description={t('settings.quickMessages.description')} showSaveStatus>
      {messages.length > 0 ? (
        <SettingsSection title={t('settings.quickMessages.preview')}>
          <QuickMessageLine
            messages={messages}
            touch={isMobile}
            onPick={setEditing}
            onManage={() => setEditing('new')}
            manageLabel={t('settings.quickMessages.add')}
          />
        </SettingsSection>
      ) : null}
      <SettingsSection
        title={t('settings.quickMessages.count', { count: messages.length })}
        settingsItem="quick-messages.list"
        headerAction={(
          <Button type="button" size="sm" disabled={messages.length >= QUICK_MESSAGES_MAX} onClick={() => setEditing('new')}>
            <Icon name="add" className="size-3.5" />
            {t('settings.quickMessages.add')}
          </Button>
        )}
      >
        {messages.length === 0 ? (
          <p className="typography-meta text-muted-foreground">{t('settings.quickMessages.empty')}</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={messages} strategy={verticalListSortingStrategy}>
              <ul>
                {messages.map((message, index) => (
                  <QuickMessageRow
                    key={message.id}
                    message={message}
                    scope={scopeOf(message.projectId)}
                    first={index === 0}
                    last={index === messages.length - 1}
                    onMove={(step) => move(index, index + step)}
                    onEdit={() => setEditing(message)}
                    onDelete={() => { void remove(message); }}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </SettingsSection>
      <QuickMessageDialog editing={editing} projects={projects} onSave={save} onClose={() => setEditing(null)} />
      {dialog}
    </SettingsPageLayout>
  );
};

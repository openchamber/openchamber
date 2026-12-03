import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button as UiButton } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function ShortTextarea(props: React.ComponentProps<typeof Textarea>) {
  return <Textarea className="min-h-10" maxLength={4000} {...props} />;
}

export function NoteToggle({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <UiButton
      type="button"
      variant="ghost"
      size="xs"
      className="w-fit px-0 has-[>svg]:px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
      onClick={onOpen}
    >
      <Icon name="add" className="size-3.5" />
      {t('chat.uiBlock.note.add')}
    </UiButton>
  );
}

export function NoteOnlyButton({ note, disabled, onAnswer, className }: { note: string; disabled?: boolean; onAnswer: () => void; className?: string }) {
  const { t } = useI18n();
  return (
    <UiButton
      type="button"
      variant="ghost"
      className={cn('text-muted-foreground hover:bg-transparent hover:text-foreground', className)}
      disabled={disabled || !note.trim()}
      onClick={onAnswer}
    >
      {t('chat.uiBlock.note.answerOnly')}
    </UiButton>
  );
}

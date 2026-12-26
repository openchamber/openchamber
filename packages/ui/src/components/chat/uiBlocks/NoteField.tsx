import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button as UiButton } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { cn } from '@/lib/utils';
import { ProseTextarea } from '@/components/ui/prose-field';

export function ShortTextarea(props: React.ComponentProps<typeof ProseTextarea>) {
  return <ProseTextarea className="min-h-10" maxLength={4000} {...props} />;
}

export function NoteField({ value, disabled, rows, autoFocus, onChange, onSubmit }: {
  value: string;
  disabled: boolean;
  rows: number;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  const { t } = useI18n();
  return (
    <ShortTextarea
      value={value}
      placeholder={t('chat.uiBlock.note.placeholder')}
      aria-label={t('chat.uiBlock.note.label')}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (!onSubmit || isIMECompositionEvent(event)) return;
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onSubmit();
      }}
      rows={rows}
      autoFocus={autoFocus}
    />
  );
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

export function NoteOnlyButton({ note, disabled, onAnswer, className, outline = false }: { note: string; disabled?: boolean; onAnswer: () => void; className?: string; outline?: boolean }) {
  const { t } = useI18n();
  return (
    <UiButton
      type="button"
      variant={outline ? 'outline' : 'ghost'}
      className={cn(outline ? 'w-fit' : 'text-muted-foreground hover:bg-transparent hover:text-foreground', className)}
      disabled={disabled || !note.trim()}
      onClick={onAnswer}
    >
      {t('chat.uiBlock.note.answerOnly')}
    </UiButton>
  );
}

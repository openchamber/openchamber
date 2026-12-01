import React from 'react';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';

export function NoteField({ value, disabled, rows, autoFocus, onChange, onSubmit }: {
  value: string;
  disabled: boolean;
  rows: number;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  return (
    <Textarea
      className="min-h-10"
      maxLength={4000}
      value={value}
      placeholder={t('chat.uiBlock.note.placeholder')}
      aria-label={t('chat.uiBlock.note.label')}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (isIMECompositionEvent(event)) return;
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onSubmit();
      }}
      rows={rows}
      autoFocus={autoFocus}
    />
  );
}

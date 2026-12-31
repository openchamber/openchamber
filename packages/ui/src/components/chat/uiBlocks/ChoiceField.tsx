import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button as UiButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Radio } from '@/components/ui/radio';
import { useAfterPress } from '@/hooks/useAfterPress';
import { useI18n } from '@/lib/i18n';
import { dominantTextDirection } from '@/lib/i18n/textDirection';
import { cn } from '@/lib/utils';
import { blockProps, choiceOption } from './catalog';
import { FormContext, useBlockProps, type NodeProps } from './blockForm';
import { ShortTextarea } from './NoteField';

export function Choice({ props }: NodeProps) {
  const { t } = useI18n();
  const value = useBlockProps(blockProps.Choice, props);
  const form = React.useContext(FormContext);
  const note = value ? form.fieldNotes.get(value.name) ?? '' : '';
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [noteOpened, setNoteOpened] = React.useState(false);
  const foldEmptyNote = useAfterPress(noteOpen, () => {
    if (!form.disabled && !note.trim()) setNoteOpen(false);
  });
  if (!value) return null;
  const question = value.label || value.name;
  const showNote = noteOpen || note.trim() !== '';
  const noteToggle = form.readOnly || showNote ? null : (
    <UiButton
      type="button"
      variant="ghost"
      size="xs"
      className="-my-1 px-1 has-[>svg]:px-1"
      disabled={form.disabled}
      aria-label={t('chat.uiBlock.note.addTo', { question })}
      title={t('chat.uiBlock.note.add')}
      onClick={() => {
        setNoteOpen(true);
        setNoteOpened(true);
      }}
    >
      <Icon name="sticky-note" className="size-3.5" />
    </UiButton>
  );
  const current = form.values[value.name];
  const chosen = Array.isArray(current) ? current : current ? [current] : [];
  const toggle = (option: string) => {
    if (form.disabled) return;
    if (!value.multiple) {
      form.setValue(value.name, chosen.includes(option) ? '' : option);
      return;
    }
    form.setValue(value.name, chosen.includes(option) ? chosen.filter((item) => item !== option) : [...chosen, option]);
  };
  const options = value.options.map((entry) => choiceOption.parse(entry));
  const dir = dominantTextDirection(value.label, ...options.flatMap((option) => [option.label, option.description]));
  return (
    <div dir={dir} className="flex flex-col gap-0.5">
      {(value.label || noteToggle) && (
        <div className="flex items-center gap-1">
          {value.label && <span className="min-w-0 typography-meta font-medium text-foreground">{value.label}</span>}
          {noteToggle}
        </div>
      )}
      <div className="flex flex-col gap-0.5" role="group" aria-label={question}>
        {options.map(({ label: option, description }) => {
          const selected = chosen.includes(option);
          return (
            <div
              key={option}
              onClick={() => toggle(option)}
              className={cn('rounded-lg px-2.5 py-2 transition-colors duration-150 pointer-coarse:min-h-11', selected && 'bg-interactive-selection',
                form.disabled ? 'cursor-not-allowed opacity-60' : cn('cursor-pointer', !selected && 'hover:bg-[var(--interactive-hover)]'))}
            >
              <div className="flex items-center gap-2">
                {value.multiple
                  ? <Checkbox checked={selected} onChange={() => toggle(option)} disabled={form.disabled} ariaLabel={option} />
                  : <Radio checked={selected} onChange={() => toggle(option)} disabled={form.disabled} ariaLabel={option} deselectable />}
                <span className={cn('typography-meta min-w-0', selected ? 'text-interactive-selection-foreground' : 'text-foreground/80')}>{option}</span>
              </div>
              {description && <div className="typography-micro break-words ps-[22px] text-muted-foreground">{description}</div>}
            </div>
          );
        })}
      </div>
      {showNote && (
        <ShortTextarea
          className="mt-1 min-h-10"
          rows={1}
          value={note}
          placeholder={t('chat.uiBlock.note.placeholder')}
          aria-label={t('chat.uiBlock.note.on', { question })}
          disabled={form.disabled}
          autoFocus={noteOpened}
          onChange={(event) => form.setFieldNote(value.name, event.target.value)}
          onBlur={foldEmptyNote}
        />
      )}
    </div>
  );
}

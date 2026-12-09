import React from 'react';

import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { ensureKitStyles } from '@/components/chat/lib/visualKit';
import { NoteOnlyButton, ShortTextarea } from '@/components/chat/uiBlocks/NoteField';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import type { LeadQuestion } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';

export type QuestionDraft = { pick?: string; note: string; noteOpen?: boolean };

const Prose: React.FC<{ text: string; muted?: boolean }> = ({ text, muted = false }) => (
  <SimpleMarkdownRenderer
    content={text}
    className={cn('typography-meta [&_p]:my-0', muted ? 'text-muted-foreground' : 'text-foreground')}
    enableFileReferences={false}
  />
);

export const LeadQuestionCard: React.FC<{
  item: LeadQuestion;
  origin: string | undefined;
  age: string;
  draft: QuestionDraft | undefined;
  disabled: boolean;
  onPick: (option: string) => void;
  onNote: (note: string) => void;
  onOpenNote: () => void;
  onAnswerWithNote: () => void;
}> = ({ item, origin, age, draft, disabled, onPick, onNote, onOpenNote, onAnswerWithNote }) => {
  const { t } = useI18n();
  React.useInsertionEffect(ensureKitStyles, []);
  const note = draft?.note ?? '';
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const noteOpen = draft?.noteOpen === true || note !== '';
  const [noteOpened, setNoteOpened] = React.useState(false);
  const detailsId = React.useId();
  const recommended = item.options.find((option) => option.label === item.recommended);
  const options = recommended ? [recommended, ...item.options.filter((option) => option !== recommended)] : item.options;
  const effects = options.filter((option) => option.effect);
  const hasDetails = item.about !== '' || effects.length > 0;
  const title = <span dir="auto" className="oc-ui-block-title min-w-0 flex-1 font-medium text-foreground">{item.title}</span>;
  return (
    <li className="oc-box flex flex-col gap-2" data-lead-question={item.id}>
      <div className="flex flex-col gap-0.5">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            className="flex min-w-0 items-start gap-1 text-start"
            onClick={() => setDetailsOpen((open) => !open)}
          >
            <Icon name="arrow-right-s" className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150', detailsOpen && 'rotate-90 rtl:-rotate-90')} />
            {title}
          </button>
        ) : <div className="flex min-w-0">{title}</div>}
        <div className={cn('typography-micro text-muted-foreground', hasDetails && 'ps-5')}>
          {origin ? `${t('chat.leadDigest.question.from', { session: origin })} · ${age}` : age}
        </div>
      </div>
      {item.question ? <Prose text={item.question} /> : null}
      {hasDetails ? (
        <div id={detailsId} hidden={!detailsOpen} className="flex flex-col gap-1.5">
          {item.about ? <Prose text={item.about} muted /> : null}
          {effects.length > 0 ? (
            <dl className="m-0 flex flex-col gap-0.5 typography-meta">
              {effects.map((option) => (
                <div key={option.label} className="flex flex-wrap gap-x-1.5">
                  <dt className="text-foreground">{option.label}</dt>
                  <dd className="m-0 text-muted-foreground">{option.effect}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}
      {noteOpen ? (
        <ShortTextarea
          value={note}
          placeholder={t('chat.uiBlock.note.placeholder')}
          aria-label={t('chat.uiBlock.note.on', { question: item.title })}
          disabled={disabled}
          rows={1}
          autoFocus={noteOpened}
          onChange={(event) => onNote(event.target.value)}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {options.map((option) => {
          const picked = draft?.pick === option.label;
          const button = (
            <Button
              type="button"
              variant={picked || (option === recommended && draft?.pick === undefined) ? 'default' : 'outline'}
              className="h-auto min-h-8 w-fit max-w-full whitespace-normal py-1 text-start"
              aria-pressed={picked}
              disabled={disabled}
              onClick={() => onPick(option.label)}
            >
              {picked ? <Icon name="check" className="size-3.5" /> : null}
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {option.label}
                {option === recommended ? <>{' '}<span className="whitespace-nowrap font-normal opacity-70">{t('chat.leadDigest.recommended')}</span></> : null}
              </span>
            </Button>
          );
          return option.effect ? (
            <Tooltip key={option.label}>
              <TooltipTrigger asChild>{button}</TooltipTrigger>
              <TooltipContent side="top" sideOffset={6} className="max-w-xs">{option.effect}</TooltipContent>
            </Tooltip>
          ) : <React.Fragment key={option.label}>{button}</React.Fragment>;
        })}
        {noteOpen ? <NoteOnlyButton note={note} disabled={disabled} onAnswer={onAnswerWithNote} /> : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:bg-transparent hover:text-foreground"
            aria-label={t('chat.uiBlock.note.addTo', { question: item.title })}
            title={t('chat.uiBlock.note.add')}
            disabled={disabled}
            onClick={() => {
              onOpenNote();
              setNoteOpened(true);
            }}
          >
            <Icon name="sticky-note" className="size-4" />
          </Button>
        )}
      </div>
    </li>
  );
};

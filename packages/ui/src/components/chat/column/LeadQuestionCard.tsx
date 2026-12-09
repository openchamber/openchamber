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
import type { QuestionDraft } from './leadDigestDraft';

const Prose: React.FC<{ text: string; muted?: boolean }> = ({ text, muted = false }) => (
  <SimpleMarkdownRenderer
    content={text}
    className={cn('typography-meta [&_p]:my-0', muted ? 'text-muted-foreground' : 'text-foreground')}
    enableFileReferences={false}
  />
);

const TITLE_CLASS = 'min-w-0 typography-meta font-medium text-foreground';

export const AnsweredQuestionCard: React.FC<{
  item: LeadQuestion;
  draft: QuestionDraft;
  disabled: boolean;
  onChange?: () => void;
}> = ({ item, draft, disabled, onChange }) => {
  const { t } = useI18n();
  React.useInsertionEffect(ensureKitStyles, []);
  const note = draft.note.trim();
  return (
    <li className="oc-box flex flex-col gap-0.5 py-2" data-lead-question={item.id} data-lead-question-state={onChange ? 'staged' : 'sent'}>
      <div className="flex min-w-0 items-center gap-2">
        <span dir="auto" className={cn(TITLE_CLASS, 'flex-1 truncate')} title={item.title}>{item.title}</span>
        <Icon name="checkbox-circle" className="size-3.5 shrink-0 text-[var(--status-success)]" />
        <span dir="auto" className="min-w-0 max-w-[50%] truncate typography-meta font-medium text-[var(--primary-text)]">
          {draft.pick ?? t('chat.uiBlock.note.label')}
        </span>
        {onChange ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
            disabled={disabled}
            onClick={onChange}
          >
            {t('chat.uiBlock.change')}
          </Button>
        ) : (
          <span className="shrink-0 typography-micro text-muted-foreground">{t('chat.uiBlock.sent')}</span>
        )}
      </div>
      {note ? <div dir="auto" className="line-clamp-2 typography-meta text-muted-foreground">{note}</div> : null}
    </li>
  );
};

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
  const title = <span dir="auto" className={cn(TITLE_CLASS, 'flex-1')}>{item.title}</span>;
  return (
    <li className="oc-box flex flex-col gap-2" data-lead-question={item.id}>
      <div className="flex flex-col gap-0.5">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            className="group/title flex min-w-0 items-start gap-1 text-start"
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {title}
            <Icon
              name="arrow-down-s"
              className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/title:text-foreground', detailsOpen && 'rotate-180')}
            />
          </button>
        ) : <div className="flex min-w-0">{title}</div>}
        <div className="typography-micro text-muted-foreground">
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
      <div className="flex flex-wrap items-center gap-1.5">
        {options.map((option) => {
          const button = (
            <Button
              type="button"
              size="sm"
              variant={option === recommended ? 'default' : 'outline'}
              className="h-auto min-h-7 w-fit max-w-full whitespace-normal py-1 text-start typography-meta"
              disabled={disabled}
              onClick={() => onPick(option.label)}
            >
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
        {noteOpen ? <NoteOnlyButton note={note} disabled={disabled} onAnswer={onAnswerWithNote} className="h-7 px-2.5 typography-meta" /> : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:bg-transparent hover:text-foreground"
            aria-label={t('chat.uiBlock.note.addTo', { question: item.title })}
            title={t('chat.uiBlock.note.add')}
            disabled={disabled}
            onClick={() => {
              onOpenNote();
              setNoteOpened(true);
            }}
          >
            <Icon name="sticky-note" className="size-3.5" />
          </Button>
        )}
      </div>
    </li>
  );
};

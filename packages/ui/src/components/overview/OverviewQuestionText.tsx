import React from 'react';
import { MarkdownContent } from '@/components/chat/MarkdownRenderer';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useOverviewQuestionText } from '@/hooks/useOverviewQuestionText';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { isNodeUnreachable, useNodeMark } from '@/lib/locations/nodes-store';
import { questionTextItems, type QuestionTextItem } from '@/lib/overview/questionText';
import { cn } from '@/lib/utils';

const Divider: React.FC<{ label: string; asked?: boolean }> = ({ label, asked }) => (
  <div data-question-mark={asked || undefined} className={cn('flex w-full items-center gap-2 py-1 typography-micro', asked ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
    <span aria-hidden="true" className={cn('h-px flex-1', asked ? 'bg-[var(--status-warning)]' : 'bg-border')} />
    <span>{label}</span>
    <span aria-hidden="true" className={cn('h-px flex-1', asked ? 'bg-[var(--status-warning)]' : 'bg-border')} />
  </div>
);

export const OverviewQuestionText: React.FC<{
  layout: 'page' | 'mobile';
  sessionID: string;
  tool: { messageID: string; id: string };
  directory: string | undefined;
  linkDirectory: string | null;
  revertedFrom: string | undefined;
  connectionLost: boolean;
}> = ({ layout, sessionID, tool, directory, linkDirectory, revertedFrom, connectionLost }) => {
  const { t } = useI18n();
  const machine = useNodeMark(nodeIdOfLocation(directory));
  const unreachable = connectionLost || isNodeUnreachable(machine);
  const { open, toggleOpen, loaded, reading, failure, read, section, toggle, box } = useOverviewQuestionText({ sessionID, tool, directory, unreachable });

  const shown = loaded ? questionTextItems(loaded.records, tool, loaded, revertedFrom) : null;
  const status = 'typography-micro text-muted-foreground';
  const failed = <span role="alert" className={status}>{t('overview.questionText.failed')}</span>;
  const more = (step: 'earlier' | 'later') => (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="xs" variant="outline" aria-busy={reading === step || undefined} aria-disabled={unreachable || undefined} className="aria-disabled:opacity-50" onClick={() => void read(step)}>
        <ButtonFeedback state={reading === step ? 'pending' : null}>
          {failure?.step === step ? t('chat.container.sessionLoadError.retry') : t(step === 'earlier' ? 'overview.questionText.earlier' : 'overview.questionText.later')}
        </ButtonFeedback>
      </Button>
      {failure?.step === step ? failed : null}
    </div>
  );
  const text = (item: Extract<QuestionTextItem, { kind: 'text' }>) => (
    <div key={item.key} data-question-text={item.from} className={cn('w-full min-w-0', item.from === 'user' && 'border-s-2 border-border ps-2 text-muted-foreground')}>
      {linkDirectory === null ? <div className="typography-meta whitespace-pre-wrap">{item.text}</div> : (
        <MarkdownContent
          content={item.text}
          variant="tool"
          singleTilde={false}
          className="form-markdown typography-meta"
          mediaMode="assistant"
          directory={linkDirectory}
          sessionId={sessionID}
          messageId={item.messageID}
        />
      )}
    </div>
  );
  const body = shown && loaded ? (
    <div className="flex w-full min-w-0 flex-col items-start gap-2">
      {loaded.hasOlder || shown.hiddenEarlier ? more('earlier') : null}
      {shown.items.map((item) => (item.kind === 'text' ? text(item)
        : item.kind === 'mark' ? <Divider key={item.key} asked label={t('overview.questionText.mark')} />
          : <Divider key={item.key} label={t('overview.questionText.turn')} />))}
      {!shown.hasText ? <span className={status}>{t('overview.questionText.none')}</span> : null}
      {loaded.nothingLater ? <span role="status" className={status}>{t('overview.questionText.nothingLater')}</span> : null}
      {more('later')}
    </div>
  ) : null;

  return (
    <div ref={section} data-selection-kept-from-chat className="flex w-full min-w-0 flex-col items-start gap-1 [overflow-anchor:none]">
      <Button ref={toggle} size="xs" variant="ghost" aria-expanded={open} onClick={toggleOpen}>
        <ButtonFeedback state={reading === 'first' ? 'pending' : null}>{t(open ? 'overview.questionText.hide' : 'overview.questionText.show')}</ButtonFeedback>
      </Button>
      {open ? (
        <>
          {reading === 'first' ? <span role="status" className={status}>{t('common.loading')}</span> : null}
          {body && (layout === 'mobile' ? body : <ScrollableOverlay ref={box} outerClassName="max-h-[35vh]" className="overscroll-contain" disableHorizontal>{body}</ScrollableOverlay>)}
          {!body && !reading && (loaded || failure?.gone) ? <span role="status" className={status}>{t('overview.questionText.gone')}</span> : null}
          {!body && !reading && !loaded && !failure?.gone ? (
            <div className="flex flex-wrap items-center gap-2">
              {failure ? failed : null}
              <Button size="xs" variant="outline" aria-disabled={unreachable || undefined} className="aria-disabled:opacity-50" onClick={() => void read('first')}>
                {t('chat.container.sessionLoadError.retry')}
              </Button>
            </div>
          ) : null}
          {unreachable ? (
            <span role="status" className={status}>
              {connectionLost ? t('overview.questionText.lost') : t('chat.chatInput.machines.unavailableShort', { machine: machine?.name ?? '' })}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

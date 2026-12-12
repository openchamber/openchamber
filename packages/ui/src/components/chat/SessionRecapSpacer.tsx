import React from 'react';
import { useSessionAssistState } from '@/hooks/useSessionAssist';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMessageSelecting } from '@/stores/useMessageSelectionStore';

interface SessionRecapNoteProps {
  sessionId: string;
  directory?: string;
  isMobile: boolean;
}

const plainRecap = (recap: string): string => recap
  .replace(/`([^`]+)`/g, '$1')
  .replace(/\*\*([^*]+)\*\*/g, '$1');

const TOP_FADE_PX = 48;

export const SessionRecapText: React.FC<{ recap: string; isMobile: boolean }> = ({ recap, isMobile }) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState<{ recap: string; clampedHeight: number; maxHeight: number } | null>(null);
  const expanded = open !== null && open.recap === recap;
  const watchScroller = React.useCallback((button: HTMLButtonElement | null) => {
    const scroller = expanded ? button?.closest('.chat-scroll') : null;
    if (!scroller || !globalThis.ResizeObserver) return undefined;
    const height = scroller.clientHeight;
    const observer = new ResizeObserver(() => {
      if (scroller.clientHeight !== height) setOpen(null);
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [expanded]);

  const toggle = (button: HTMLButtonElement) => {
    if (expanded) {
      setOpen(null);
      return;
    }
    const clampedHeight = button.offsetHeight;
    const scrollerTop = button.closest('.chat-scroll')?.getBoundingClientRect().top ?? 0;
    const room = button.getBoundingClientRect().bottom - scrollerTop - TOP_FADE_PX;
    setOpen({ recap, clampedHeight, maxHeight: Math.max(clampedHeight, room) });
  };

  return (
    <div aria-label={t('chat.recap.aria')} className={cn(expanded && 'flex items-end')} style={expanded ? { height: open.clampedHeight } : undefined}>
      <button
        ref={watchScroller}
        type="button"
        aria-expanded={expanded}
        onClick={(event) => toggle(event.currentTarget)}
        style={expanded ? { maxHeight: open.maxHeight } : undefined}
        className={cn('block w-full cursor-pointer text-start typography-meta text-muted-foreground', expanded ? 'overflow-y-auto rounded-md bg-background [overflow-wrap:anywhere]' : (isMobile ? 'line-clamp-3' : 'line-clamp-2'))}
      >
        <span className="italic text-muted-foreground">{t('chat.recap.label')} </span>
        {plainRecap(recap)}
      </button>
    </div>
  );
};

const SessionRecapNote: React.FC<SessionRecapNoteProps> = React.memo(({ sessionId, directory, isMobile }) => {
  const { visibleRecap } = useSessionAssistState(sessionId, directory);

  return visibleRecap ? <SessionRecapText recap={visibleRecap} isMobile={isMobile} /> : null;
});

SessionRecapNote.displayName = 'SessionRecapNote';

export const SessionRecapHint: React.FC<SessionRecapNoteProps> = (props) => {
  const selecting = useMessageSelecting(props.sessionId);
  return (
    <div
      className="oc-recap-hint absolute inset-x-0 top-0"
      inert={selecting || undefined}
    >
      <div className="chat-message-column">
        <SessionRecapNote {...props} />
      </div>
    </div>
  );
};

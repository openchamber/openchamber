import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import type { RenderedPageAsk } from '@/lib/opencode/tools';
import { cn } from '@/lib/utils';

function WaitingDot() {
    const blink = useWaitingBlink(true);
    return <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full bg-[var(--primary-base)]', blink)} />;
}

export function PageAskStatus({ ask, answeredSummary, inControls = false }: { ask: RenderedPageAsk; answeredSummary: string | undefined; inControls?: boolean }) {
    const { t } = useI18n();
    const status = answeredSummary !== undefined
        ? t('chat.htmlRender.answered', { summary: answeredSummary.trim().replace(/\s*\n\s*/g, ' · ') })
        : ask.kind === 'waiting'
            ? t('chat.htmlRender.waiting')
            : ask.kind === 'answered-in-chat'
                ? t('chat.htmlRender.answeredInChat')
                : ask.kind === 'chat-sent-earlier'
                    ? t('chat.htmlRender.chatSentEarlier')
                    : ask.kind === 'declined'
                        ? t('chat.htmlRender.declined')
                        : ask.kind === 'unanswered'
                            ? t('chat.htmlRender.unanswered')
                            : ask.kind === 'not-drawn' ? t('chat.htmlRender.notDrawn') : null;
    if (!status) return null;
    const undelivered = 'undelivered' in ask && ask.undelivered;
    const waiting = ask.kind === 'waiting' && answeredSummary === undefined;
    return (
        <div className={cn('flex min-w-0 items-center gap-1.5 typography-meta text-muted-foreground', inControls ? 'min-h-8 flex-1 basis-40' : 'mt-1')} data-html-render-status={ask.kind}>
            {waiting ? <WaitingDot /> : null}
            <span className="min-w-0 truncate" title={status}>{status}</span>
            {undelivered ? <span className="shrink-0" data-html-render-undelivered="">· {t('chat.htmlRender.undelivered')}</span> : null}
        </div>
    );
}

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
    let status: string | undefined;
    if (ask.kind === 'withdrawn') {
        status = t('chat.htmlRender.withdrawn', { reason: ask.reason });
    } else if (answeredSummary !== undefined) {
        status = t('chat.htmlRender.answered', { summary: answeredSummary.trim().replace(/\s*\n\s*/g, ' · ') });
    } else {
        switch (ask.kind) {
            case 'waiting': status = t('chat.htmlRender.waiting'); break;
            case 'answered-in-chat': status = t('chat.htmlRender.answeredInChat'); break;
            case 'chat-sent-earlier': status = t('chat.htmlRender.chatSentEarlier'); break;
            case 'declined': status = t('chat.htmlRender.declined'); break;
            case 'unanswered': status = t('chat.htmlRender.unanswered'); break;
            case 'not-drawn': status = t('chat.htmlRender.notDrawn'); break;
        }
    }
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

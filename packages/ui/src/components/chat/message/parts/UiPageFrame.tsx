import React from 'react';
import { toast } from '@/components/ui';
import { dispatchPageWaiting } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { useI18n } from '@/lib/i18n';
import type { ToolPart } from '@/lib/opencode/model';
import type { RenderedPageAsk } from '@/lib/opencode/tools';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useGuestsStore } from '@/lib/guests/store';
import { answerRenderedPage } from '@/lib/renderPageAnswer';
import { pageAnswerSummary, uiBlockAnswerData, type UiBlockAnswer } from '../../uiBlocks/answer';
import type { UiBlockHost } from '../../uiBlocks/UiBlock';
import { useUiBlockComponent } from '../../uiBlocks/useUiBlockComponent';
import { DeclinePageButton } from './DeclinePageButton';
import { usePageDecline } from './usePageDecline';
import { PageAskStatus } from './PageAskStatus';
import { pageBlocksTurn } from './usePageAsk';

export function UiPageFrame({ part, source, ask }: { part: ToolPart; source: string; ask: RenderedPageAsk }) {
    const { t } = useI18n();
    const UiBlock = useUiBlockComponent();
    const [sentSummary, setSentSummary] = React.useState<string | null>(null);
    const [submitting, setSubmitting] = React.useState(false);
    const { sessionID, callID } = part;
    const [decline, sendDecline, declineConfirmDialog] = usePageDecline(
        sessionID,
        callID,
        ask.kind === 'waiting' && sentSummary === null && !submitting,
    );
    const waiting = ask.kind === 'waiting' && sentSummary === null && decline !== 'declined';
    const blocking = waiting && pageBlocksTurn(ask);
    const [offered, setOffered] = React.useState(waiting);
    if (waiting && !offered) setOffered(true);
    const catalogReady = useGuestsStore((state) => state.status === 'ready');
    const acknowledgesDraw = ask.kind === 'drawing' && !isVSCodeRuntime();
    const mayReportNotDrawn = (waiting && (blocking || catalogReady)) || acknowledgesDraw;

    const submit = React.useCallback(async (answer: UiBlockAnswer) => {
        const summary = pageAnswerSummary(answer.summary);
        setSubmitting(true);
        try {
            await answerRenderedPage({ sessionId: sessionID, callId: callID, summary, data: answer.data });
            setSentSummary(summary);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            toast.error(t('chat.htmlRender.answerFailed'), { description: message });
            throw error;
        } finally {
            setSubmitting(false);
        }
    }, [callID, sessionID, t]);

    const host = React.useMemo<UiBlockHost>(() => {
        const answered = ask.kind === 'answered' ? uiBlockAnswerData.safeParse(ask.data) : null;
        return {
            kind: 'page',
            submit: waiting && decline === 'idle' ? submit : null,
            answered: answered?.success ? answered.data : null,
            withdrawn: ask.kind === 'withdrawn',
        };
    }, [ask, waiting, decline, submit]);

    const [failed, setFailed] = React.useState(false);
    const statusInControls = offered && !waiting && !failed && UiBlock !== null;
    const reported = React.useRef(false);
    const reportNotDrawn = React.useCallback((errors: string[]) => {
        setFailed(true);
        if (!mayReportNotDrawn || reported.current) return;
        reported.current = true;
        void answerRenderedPage({ sessionId: sessionID, callId: callID, notDrawn: errors }).catch(() => {});
    }, [mayReportNotDrawn, sessionID, callID]);

    const drawnReported = React.useRef(false);
    const reportDrawn = React.useCallback(() => {
        if (drawnReported.current) return;
        drawnReported.current = true;
        void answerRenderedPage({ sessionId: sessionID, callId: callID, drawn: true }).catch(() => {});
    }, [sessionID, callID]);

    const blockRef = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (blocking) dispatchPageWaiting(blockRef.current);
    }, [blocking]);

    const status = (inControls: boolean) => (
        <PageAskStatus
            ask={decline === 'declined' && ask.kind === 'waiting' ? { kind: 'declined' } : ask}
            answeredSummary={ask.kind === 'answered' ? ask.summary : sentSummary ?? undefined}
            inControls={inControls}
        />
    );

    return (
        <div ref={blockRef} className="my-2" data-ui-render-part={part.id} data-ui-render-message={part.messageID} data-waiting-page={blocking ? part.id : undefined}>
            {UiBlock
                ? (
                    <UiBlock
                        source={source}
                        complete
                        host={host}
                        onNotDrawn={reportNotDrawn}
                        onDrawn={acknowledgesDraw ? reportDrawn : undefined}
                        outlineNoteAnswer
                        actions={waiting
                            ? (hasNote) => <DeclinePageButton onDecline={() => { void sendDecline(hasNote); }} disabled={submitting} sending={decline === 'sending'} />
                            : statusInControls ? () => status(true) : undefined}
                    />
                )
                : <pre dir="ltr" data-chat-quote-pending="true"><code>{source}</code></pre>}
            {ask.kind === 'withdrawn' ? null : declineConfirmDialog}
            {statusInControls ? null : status(false)}
        </div>
    );
}

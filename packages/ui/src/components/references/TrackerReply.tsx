import * as React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { ButtonTooltip, TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { ProseTextarea } from '@/components/ui/prose-field';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { TrackerCommentCreateInput, TrackerItem } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { formatShortcutForDisplay } from '@/lib/shortcuts';
import { trackerAccountIdOn, useTrackerAuthEntry } from '@/stores/useTrackerAuthStore';
import { forgetTrackerReplyDraft, rememberTrackerReplyDraft, trackerReplyDraft, trackerReplyDraftKey } from './trackerReplyDrafts';

const TrackerReplyEditor: React.FC<{
    item: TrackerItem;
    account: string;
    draftKey: string;
    onRefresh: () => void;
}> = ({ item, account, draftKey, onRefresh }) => {
    const { t } = useI18n();
    const { trackers } = useRuntimeAPIs();
    const [text, setText] = React.useState(() => trackerReplyDraft(draftKey) ?? '');
    const [busy, setBusy] = React.useState(false);
    const body = text.trim() ? text : null;
    const shortcut = formatShortcutForDisplay('mod+enter');

    const change = (value: string) => {
        setText(value);
        rememberTrackerReplyDraft(draftKey, value);
    };

    const comment = async () => {
        if (!body || busy || !trackers) return;
        setBusy(true);
        try {
            const input: TrackerCommentCreateInput = { identifier: item.identifier, body, account: account || null };
            if (item.instance) input.instance = item.instance;
            const result = await trackers.commentCreate(item.provider, input);
            if (!result.connected || !result.comment) {
                toast.error(t('sourceBoard.reply.toast.commentFailed', { reference: item.identifier }));
                return;
            }
            if (trackerReplyDraft(draftKey) === body) forgetTrackerReplyDraft(draftKey);
            setText((current) => (current === body ? '' : current));
            toast.success(t('sourceBoard.reply.toast.commented', { reference: item.identifier }));
            onRefresh();
        } catch (error) {
            toast.error(t('sourceBoard.reply.toast.commentFailed', { reference: item.identifier }), { description: error instanceof Error ? error.message : String(error) });
        } finally {
            setBusy(false);
        }
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (isIMECompositionEvent(event)) return;
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void comment();
        }
    };

    return (
        <section className="flex flex-col gap-2 border-t border-edge pt-4" aria-label={t('sourceBoard.reply.label')}>
            <ProseTextarea
                value={text}
                onChange={(event) => change(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t('sourceBoard.reply.placeholder')}
                aria-label={t('sourceBoard.reply.label')}
                disabled={busy}
                rows={3}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
                <ButtonTooltip label={<TooltipLabelWithShortcut label={t('sourceBoard.reply.comment')} shortcut={shortcut} />}>
                    <Button size="sm" onClick={() => void comment()} disabled={busy || !body} aria-busy={busy}>
                        <ButtonFeedback state={busy ? 'pending' : null}>
                            <Icon name="chat-1" className="size-3.5" />
                            {t('sourceBoard.reply.comment')}
                        </ButtonFeedback>
                    </Button>
                </ButtonTooltip>
            </div>
        </section>
    );
};

export const TrackerReply: React.FC<{
    item: TrackerItem;
    onRefresh: () => void;
}> = ({ item, onRefresh }) => {
    const account = trackerAccountIdOn(useTrackerAuthEntry(item.provider), item.instance);
    const draftKey = trackerReplyDraftKey(item.provider, account, item.identifier);
    return <TrackerReplyEditor key={draftKey} item={item} account={account} draftKey={draftKey} onRefresh={onRefresh} />;
};

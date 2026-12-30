import React from 'react';
import { usePlayMessageTTS } from '@/hooks/useMessageTTS';
import { useI18n } from '@/lib/i18n';
import { hookConsentPreview } from '@/lib/opencode/hook-consent';
import type { Session } from '@/lib/opencode/model';
import { getLeadDigest } from '@/lib/sessionLead';
import type { Conversation } from '@/lib/voice/conversation';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useScopedBlockingForms, useScopedBlockingPermissions, useLeadSessionSelector } from '@/sync/sync-context';
import { permissionSummaryMetadataSchema, summarizePermission } from '@/components/chat/permissionSummary';

const metadataOf = (session?: Session) => session?.metadata;

export function useConversationRequests(conversation: Conversation, sessionId: string) {
    const directory = conversation.target.directory ?? undefined;
    const permissions = useScopedBlockingPermissions(sessionId, directory);
    const forms = useScopedBlockingForms(sessionId, directory);
    const play = usePlayMessageTTS();
    const { t } = useI18n();
    React.useLayoutEffect(() => {
        const keys = [...permissions, ...forms].map(item => `${item.sessionID}:${item.id}`);
        conversation.request(keys.length ? `voice:${keys.join(':')}` : undefined, key => {
            const lines: string[] = [];
            for (const permission of permissions) {
                const summary = summarizePermission(permission.action, [], permissionSummaryMetadataSchema.parse(undefined), false);
                lines.push(t('chat.permissionCard.title'), summary.tool ? t(summary.titleKey, { tool: summary.tool }) : t(summary.titleKey));
            }
            for (const form of forms) {
                const consent = hookConsentPreview(form, t);
                if (consent) {
                    lines.push(consent.title);
                    if (consent.action) lines.push(consent.action);
                    continue;
                }
                lines.push(form.title);
                for (const field of form.fields) {
                    if (field.title && field.title !== form.title) lines.push(field.title);
                    if (field.description) lines.push(field.description);
                    if (field.type === 'string' || field.type === 'multiselect') {
                        for (const option of field.options ?? []) lines.push(option.label);
                    }
                }
            }
            const text = lines.join('\n').replace(/```[\s\S]*?(?:```|$)/g, '').replace(/https?:\/\/\S+/g, '');
            void play(key, text, { summarize: false });
        });
    }, [conversation, permissions, forms, play, t]);

    const live = useLeadSessionSelector(sessionId, directory, metadataOf);
    const listed = useGlobalSessionsStore(state => live ? undefined : state.entityById.get(sessionId)?.metadata);
    const digest = React.useMemo(() => getLeadDigest({ metadata: live ?? listed }), [live, listed]);
    React.useEffect(() => {
        for (const question of digest?.questions ?? []) {
            const key = `lead:${sessionId}:${question.id}:${question.at}`;
            const text = [question.question || question.title, ...question.options.map(option => option.label)].join('\n');
            conversation.say({ key, message: key, text });
        }
    }, [conversation, digest, sessionId]);
}

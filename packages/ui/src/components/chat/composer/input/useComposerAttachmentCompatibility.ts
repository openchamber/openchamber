import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerColumn } from './useComposerColumn';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useI18n } from '@/lib/i18n';
import React from 'react';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { getUnsupportedAttachmentInputs, type AttachmentInputModality } from '@/sync/attachment-files';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { toast } from '@/components/ui';
import { useComposerTextEffect } from '../state/composerText';

const MAX_CHECKED_DRAFTS = 50;
type CheckedDraft = { modelKey: string; modalitySignature: string; attachmentIds: Set<string> };

type Dependencies = {
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentProviderId' | 'currentModelId' | 'currentModelMetadata'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'attachedFiles' | 'chatDraftIdentity' | 'currentSessionId' | 'isBtwActive'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'attachmentsToSend' | 'inlineDrafts'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
};

export function useComposerAttachmentCompatibility({
    selection, sessionScope, column, inlineContext, draftText, i18n,
}: Dependencies) {
    const { currentProviderId, currentModelId, currentModelMetadata } = selection;
    const { attachedFiles, chatDraftIdentity, currentSessionId, isBtwActive } = sessionScope;
    const { attachmentsToSend, inlineDrafts } = inlineContext;
    const { t } = i18n;
    const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : '';
    const checkedDrafts = React.useRef(new Map<string, CheckedDraft>());
    const selectionMatches = useSessionUIStore((state) => column.columnPinned || isBtwActive || state.currentSessionId === currentSessionId);

    useComposerTextEffect(draftText.composerText, (text) => {
        if (!selectionMatches) return;
        const checked = checkedDrafts.current;
        const files = attachedFiles.length ? attachmentsToSend(text) : [];
        if (!files.length) {
            checked.delete(draftKey);
            return;
        }

        const inputModalities = currentModelMetadata?.modalities?.input;
        if (!inputModalities) return;
        const modelKey = `${currentProviderId ?? ''}/${currentModelId ?? ''}`;
        const modalitySignature = inputModalities.slice().sort().join(',');
        const previous = checked.get(draftKey);
        const filesToCheck = previous?.modelKey === modelKey && previous.modalitySignature === modalitySignature
            ? files.filter((file) => !previous.attachmentIds.has(file.id))
            : files;

        if (!filesToCheck.length && previous?.attachmentIds.size === files.length) return;
        checked.delete(draftKey);
        checked.set(draftKey, { modelKey, modalitySignature, attachmentIds: new Set(files.map((file) => file.id)) });
        if (checked.size > MAX_CHECKED_DRAFTS) {
            const oldest = checked.keys().next().value;
            if (oldest !== undefined) checked.delete(oldest);
        }
        if (!filesToCheck.length) return;

        const unsupported = getUnsupportedAttachmentInputs(filesToCheck, inputModalities);
        const summarize = (filenames: string[]) => (filenames.length > 3
            ? `${filenames.slice(0, 3).join(', ')} (+${filenames.length - 3})`
            : filenames.join(', '));
        const modelName = currentModelMetadata.name ?? currentModelId ?? '';

        const images = unsupported.filter(({ modality }) => modality === 'image');
        if (images.length > 0) {
            toast.info(t('chat.chatInput.toast.imagesSentAsPathsForTextModel', {
                model: modelName,
                files: summarize(images.map(({ attachment }) => attachment.filename)),
            }), { id: `image-paths:${modelKey}` });
        }

        const incompatibleFiles = unsupported.filter(({ modality }) => modality !== 'image');
        if (incompatibleFiles.length === 0) return;

        const unsupportedModalities = Array.from(new Set(incompatibleFiles.map(({ modality }) => modality)));
        const modalityLabels: Record<AttachmentInputModality, string> = {
            text: t('chat.modelControls.modality.text'),
            image: t('chat.modelControls.modality.image'),
            pdf: t('chat.modelControls.modality.pdf'),
            audio: t('chat.modelControls.modality.audio'),
            video: t('chat.modelControls.modality.video'),
        };
        toast.info(t('chat.chatInput.toast.unsupportedAttachmentModalities', {
            model: modelName,
            modalities: unsupportedModalities.map((modality) => modalityLabels[modality]).join(', '),
            files: summarize(incompatibleFiles.map(({ attachment }) => attachment.filename)),
        }), { id: `attachment-modalities:${modelKey}` });
    }, [selectionMatches, draftKey, attachedFiles, attachmentsToSend, inlineDrafts, currentModelId, currentModelMetadata, currentProviderId, t]);
}

import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerColumn } from './useComposerColumn';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useI18n } from '@/lib/i18n';
import React from 'react';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { getUnsupportedAttachmentInputs, shownAttachments, type AttachmentInputModality } from '@/sync/attachment-files';
import { canDeliverVideoDirectly, isDirectVideoModel, MAX_DIRECT_VIDEO_BYTES } from '@/sync/model-attachment-paths';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { toast } from '@/components/ui';
import { useComposerTextEffect } from '../state/composerText';

const MAX_CHECKED_DRAFTS = 50;
type CheckedDraft = { modelKey: string; modalitySignature: string; attachmentSizes: Map<string, number> };

type Dependencies = {
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentModelMetadata' | 'btwModelMetadata'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'attachedFiles' | 'chatDraftIdentity' | 'currentSessionId' | 'isBtwActive'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'attachmentsToSend' | 'inlineDrafts'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
};

export function useComposerAttachmentCompatibility({
    selection, sessionScope, column, inlineContext, draftText, i18n,
}: Dependencies) {
    const { attachedFiles, chatDraftIdentity, currentSessionId, isBtwActive } = sessionScope;
    const model = isBtwActive ? selection.btwModelMetadata : selection.currentModelMetadata;
    const { attachmentsToSend, inlineDrafts } = inlineContext;
    const { t } = i18n;
    const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : '';
    const checkedDrafts = React.useRef(new Map<string, CheckedDraft>());
    const selectionMatches = useSessionUIStore((state) => column.columnPinned || isBtwActive || state.currentSessionId === currentSessionId);

    useComposerTextEffect(draftText.composerText, (text) => {
        if (!selectionMatches) return;
        const checked = checkedDrafts.current;
        const cited = attachedFiles.length ? attachmentsToSend(text) : [];
        const files = cited.length > 1 ? shownAttachments(cited) : cited;
        if (!files.length) {
            checked.delete(draftKey);
            return;
        }

        const inputModalities = model?.modalities?.input;
        if (!inputModalities) return;
        const modelKey = `${model.providerId}/${model.id}`;
        const modalitySignature = `${inputModalities.slice().sort().join(',')}:${isDirectVideoModel(model)}`;
        const previous = checked.get(draftKey);
        const filesToCheck = previous?.modelKey === modelKey && previous.modalitySignature === modalitySignature
            ? files.filter((file) => previous.attachmentSizes.get(file.id) !== file.size)
            : files;

        if (!filesToCheck.length && previous?.attachmentSizes.size === files.length) return;
        checked.delete(draftKey);
        checked.set(draftKey, { modelKey, modalitySignature, attachmentSizes: new Map(files.map((file) => [file.id, file.size])) });
        if (checked.size > MAX_CHECKED_DRAFTS) {
            const oldest = checked.keys().next().value;
            if (oldest !== undefined) checked.delete(oldest);
        }
        if (!filesToCheck.length) return;

        const unsupported = getUnsupportedAttachmentInputs(filesToCheck, inputModalities,
            (file) => canDeliverVideoDirectly(model, file.size));
        const summarize = (filenames: string[]) => (filenames.length > 3
            ? `${filenames.slice(0, 3).join(', ')} (+${filenames.length - 3})`
            : filenames.join(', '));
        const modelName = model.name ?? model.id;

        const images = unsupported.filter(({ modality }) => modality === 'image');
        if (images.length > 0) {
            toast.info(t('chat.chatInput.toast.imagesSentAsPathsForTextModel', {
                model: modelName,
                files: summarize(images.map(({ attachment }) => attachment.filename)),
            }), { id: `image-paths:${modelKey}` });
        }

        const directVideo = isDirectVideoModel(model);
        const isOversizedVideo = ({ attachment, modality }: (typeof unsupported)[number]) =>
            directVideo && modality === 'video' && attachment.size > MAX_DIRECT_VIDEO_BYTES;
        const oversizedVideos = unsupported.filter(isOversizedVideo);
        if (oversizedVideos.length > 0) {
            toast.info(t('chat.chatInput.toast.videoOverDirectLimit', {
                model: modelName,
                limit: MAX_DIRECT_VIDEO_BYTES / (1024 * 1024),
                files: summarize(oversizedVideos.map(({ attachment }) => attachment.filename)),
            }), { id: `video-over-limit:${modelKey}` });
        }

        const incompatibleFiles = unsupported.filter((entry) => entry.modality !== 'image' && !isOversizedVideo(entry));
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
    }, [selectionMatches, draftKey, attachedFiles, attachmentsToSend, inlineDrafts, model, t]);
}

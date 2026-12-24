import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useGuestInlineWidgetRules, type GuestInlineWidgetRule } from '@/lib/guests/inline-widgets';
import { assistantTextSegments } from '@/lib/messages/messageText';
import type { Part } from '@/lib/opencode/model';
import type { ImageExportTarget } from '@/stores/useUIStore';
import type { TurnGroupingContext } from '../../lib/turns/types';
import { buildTurnImageExportSource, resolveMessageImageExportWidth, saveMessageImageExport } from '../imageExport';
import { imageDeliveryToast, useImageExportTarget } from '../imageExportTarget';
import { MessageSliceContext } from '../messageSliceContext';

type AssistantImageInput = {
    messageId: string;
    messageContentRef: React.RefObject<HTMLDivElement | null>;
    messageTextContentRef: React.RefObject<HTMLDivElement | null>;
    assistantTextParts: Part[];
    earlierAssistantText: TurnGroupingContext['earlierAssistantText'];
};

export const useAssistantImageShare = (input: AssistantImageInput) => {
    const { t } = useI18n();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const vscode = useRuntimeAPIs().vscode;
    const imageExportTarget = useImageExportTarget();
    const slice = React.useContext(MessageSliceContext);
    const inlineWidgets = useGuestInlineWidgetRules();
    return React.useMemo(
        () => assistantImageActions(input, { t, theme, vscode, sliced: Boolean(slice), imageExportTarget, inlineWidgets }),
        [imageExportTarget, input, t, theme, vscode, slice, inlineWidgets],
    );
};

export function assistantImageActions({ messageId, messageContentRef, messageTextContentRef, assistantTextParts, earlierAssistantText }: AssistantImageInput, {
    t, theme, vscode, sliced, imageExportTarget, inlineWidgets,
}: {
    t: ReturnType<typeof useI18n>['t'];
    theme: NonNullable<ReturnType<typeof useOptionalThemeSystem>>['currentTheme'] | undefined;
    vscode: ReturnType<typeof useRuntimeAPIs>['vscode'];
    sliced: boolean;
    imageExportTarget: ImageExportTarget;
    inlineWidgets?: readonly GuestInlineWidgetRule[];
}) {
    const shareMessageAsImage = async (requestedSourceElement?: HTMLElement | null) => {
        const sourceElement = requestedSourceElement ?? messageTextContentRef.current ?? messageContentRef.current;
        if (!sourceElement) return;
        try {
            const delivery = await saveMessageImageExport({
                source: sourceElement,
                width: resolveMessageImageExportWidth(messageContentRef.current ?? sourceElement),
                fileName: `message-${messageId}.png`,
                vscode,
                target: imageExportTarget,
            });
            const outcome = imageDeliveryToast(delivery);
            if (outcome) toast[outcome.tone](t(outcome.key));
        } catch (error) {
            console.error('Failed to generate image:', error);
            toast.error(t('chat.messageBody.toast.generateImageFailed'));
        }
    };

    const shareTextAsImage = async (segments: string[], requestedSourceElement?: HTMLElement | null) => {
        if (segments.length === 0) {
            await shareMessageAsImage(requestedSourceElement);
            return;
        }
        const syntaxStyle = messageContentRef.current?.querySelector('[data-markdown-content]')?.getAttribute('style') ?? null;
        let turnSource: HTMLElement;
        try {
            turnSource = await buildTurnImageExportSource(segments, syntaxStyle, {
                width: resolveMessageImageExportWidth(messageContentRef.current),
                theme,
                inlineWidgets,
            });
        } catch (error) {
            console.error('Failed to generate image:', error);
            toast.error(t('chat.messageBody.toast.generateImageFailed'));
            return;
        }
        await shareMessageAsImage(turnSource);
    };
    const shareTurnAsImage = (requestedSourceElement?: HTMLElement | null) => shareTextAsImage(
        [...(earlierAssistantText ?? []), ...assistantTextSegments(assistantTextParts)],
        requestedSourceElement,
    );
    const shareShownMessageAsImage = (requestedSourceElement?: HTMLElement | null) => (sliced
        ? shareTextAsImage(assistantTextSegments(assistantTextParts), requestedSourceElement)
        : shareMessageAsImage(requestedSourceElement));

    return { shareTurnAsImage, shareShownMessageAsImage };
};

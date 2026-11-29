import React from 'react';
import { useI18n } from '@/lib/i18n';
import { BlockBody } from '../BlockLine';
import { QuietAction } from '../ToolResultParts';
import type { ToolContentCompletion } from '@/hooks/useToolContentCompletion';
import { ToolExpandedContent } from './ToolExpandedContent';

export function ToolRowBody({ completion, onToggle, ...props }: React.ComponentProps<typeof ToolExpandedContent> & {
    completion: ToolContentCompletion;
    onToggle: () => void;
}) {
    const { t } = useI18n();
    return (
        <BlockBody onToggle={onToggle}>
            {completion.status === 'whole' ? (
                <ToolExpandedContent {...props} />
            ) : completion.status === 'loading' ? (
                completion.showProgress ? (
                    <div className="typography-meta text-muted-foreground">{t('chat.toolPart.content.loading')}</div>
                ) : null
            ) : (
                <div className="typography-meta flex items-center gap-2 text-muted-foreground">
                    <span>{t('chat.toolPart.content.loadFailed')}</span>
                    <QuietAction label={t('chat.toolPart.content.retry')} onClick={completion.retry} />
                </div>
            )}
        </BlockBody>
    );
}

import React from 'react';
import { useI18n } from '@/lib/i18n';
import { BlockBody } from '../BlockLine';
import { QuietAction } from '../ToolResultParts';
import type { ToolContentCompletion } from '@/hooks/useToolContentCompletion';
import { ToolExpandedContent } from './ToolExpandedContent';
import { ScriptDetails } from './ScriptBody';
import { executeScript, isExecuteTool } from '@/lib/opencode/tools';
import { hasNavigationError } from '../toolRenderUtils';
import type { ToolPart } from '@/lib/opencode/model';

export function ToolRowBody({ completion, onToggle, scriptSource, ...props }: React.ComponentProps<typeof ToolExpandedContent> & {
    scriptSource?: ToolPart;
    completion: ToolContentCompletion;
    onToggle: () => void;
}) {
    const { t } = useI18n();
    const hasErrorDetail = hasNavigationError(props.part.tool, props.state.status);
    return (
        <BlockBody onToggle={onToggle}>
            {completion.status === 'whole' || hasErrorDetail || isExecuteTool(props.part.tool) ? (
                <>
                    <ToolExpandedContent {...props} />
                    {scriptSource ? <ScriptDetails input={props.part.state.input} code={executeScript(scriptSource.state.input)} /> : null}
                </>
            ) : null}
            {completion.status === 'whole' || hasErrorDetail ? null : completion.status === 'loading' ? (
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

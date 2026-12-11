import React from 'react';
import { DraftProjectName } from '@/components/chat/DraftProjectName';
import { hasRightToLeftText, isolateInsertedText } from '@/lib/i18n/textDirection';

const PROJECT_PLACEHOLDER = '{project}';

export const renderDraftTitle = (
    template: string,
    projectLabel: string | null,
    onOpenProjectPicker?: () => void,
): React.ReactNode => {
    if (!projectLabel) return template;
    const projectIndex = template.indexOf(PROJECT_PLACEHOLDER);
    if (projectIndex === -1) return template;

    return (
        <>
            {template.slice(0, projectIndex)}
            <DraftProjectName label={isolateInsertedText(projectLabel, hasRightToLeftText(template))} onOpenPicker={onOpenProjectPicker} />
            {template.slice(projectIndex + PROJECT_PLACEHOLDER.length)}
        </>
    );
};

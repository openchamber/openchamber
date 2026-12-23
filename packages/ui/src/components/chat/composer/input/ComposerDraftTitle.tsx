import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { hasRightToLeftText, isolateInsertedText } from '@/lib/i18n/textDirection';
import { DraftProjectName } from '../../DraftProjectName';
import { draftTitleParts } from '../../draftTitleParts';

export const DraftTitleTarget = React.createContext<HTMLDivElement | null>(null);
export const DraftTitleMount = React.createContext<((node: HTMLDivElement | null) => void) | null>(null);

const projectTitleClass = 'max-w-full cursor-pointer align-top wrap-anywhere [&_.underline]:decoration-muted-foreground/60 hover:[&_.underline]:decoration-foreground data-[popup-open]:[&_.underline]:decoration-foreground';

export function useDraftTitle({ heading, desktopTitle: desktop, mobile, selectedProject }: {
    heading?: string;
    desktopTitle?: boolean;
    mobile?: boolean;
    selectedProject: { kind?: string };
}) {
    const target = React.useContext(DraftTitleTarget);
    const template = desktop || target ? heading : undefined;
    const parts = template ? draftTitleParts(template) : null;
    const inline = parts !== null;
    const noProject = Boolean(template) && selectedProject.kind === 'chat';
    const projectClass = noProject ? cn(
        'max-w-full cursor-pointer px-1.5 typography-meta text-muted-foreground underline decoration-dashed decoration-muted-foreground/60 underline-offset-4 hover:text-foreground data-[popup-open]:text-foreground',
        mobile ? 'min-h-9' : 'min-h-7',
    ) : inline ? projectTitleClass : null;
    const projectName = (label: string) => (
        <DraftProjectName label={isolateInsertedText(label, hasRightToLeftText(template ?? ''))} punctuation={parts?.punctuation ?? ''} interactive />
    );
    const renderTitle = (project: React.ReactNode, branch: React.ReactNode) => {
        if (!template) return null;
        const below = noProject ? project : inline ? branch : null;
        const title = (
            <div className={cn('w-full min-w-0 text-center', desktop && (below ? 'mb-3' : 'mb-7'))}>
                <h1 className={cn('wrap-anywhere text-balance font-normal tracking-tight text-foreground', desktop ? 'min-h-[2lh] content-end text-2xl md:text-3xl' : 'text-3xl')}>
                    {inline ? <>
                        {parts.before}
                        {mobile && parts.before.trim() ? <br /> : null}
                        {project}
                        {parts.after}
                    </> : template}
                </h1>
                {below ? <div className="mt-2 flex min-w-0 justify-center">{below}</div> : null}
            </div>
        );
        return target && !desktop ? createPortal(title, target) : title;
    };
    return { inline, noProject, projectClass, projectName, renderTitle };
}

import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { PROJECT_ICON_MAP, ProjectIconImage, resolveProjectColor } from '@/lib/projectMeta';
import { cn } from '@/lib/utils';
import type { Theme } from '@/types/theme';
import { getProjectDisplayLabel, type DraftTargetProject } from '../state/useDraftTarget';

const getProjectIconColor = (projectColor?: string | null): string | undefined =>
    resolveProjectColor(projectColor) ?? undefined;

export function ProjectIcon({ project, theme }: { project: DraftTargetProject; theme: Theme }) {
    const projectIconName = project.icon ? PROJECT_ICON_MAP[project.icon] : null;
    const iconColor = getProjectIconColor(project.color);
    const fallbackIcon = project.kind === 'chat' ? (
        <Icon name="chat-4" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
    ) : projectIconName ? (
        <Icon name={projectIconName} className="h-3.5 w-3.5 shrink-0" style={iconColor ? { color: iconColor } : undefined} />
    ) : (
        <Icon name="folder" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" style={iconColor ? { color: iconColor } : undefined} />
    );

    if (project.iconImage) {
        return (
            <span
                className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[3px]"
                style={project.iconBackground ? { backgroundColor: project.iconBackground } : undefined}
            >
                <ProjectIconImage
                    project={{ id: project.id, iconImage: project.iconImage ?? null }}
                    options={{
                        themeVariant: theme.metadata.variant,
                        iconColor: theme.colors.surface.foreground,
                    }}
                    className="h-full w-full object-contain"
                    fallback={fallbackIcon}
                />
            </span>
        );
    }
    return fallbackIcon;
}

export function ProjectLabel({ project, theme, labelClassName, fitLabel }: { project: DraftTargetProject; theme: Theme; labelClassName?: string; fitLabel?: string }) {
    return (
        <span className="inline-flex min-w-0 items-center gap-1.5">
            <ProjectIcon project={project} theme={theme} />
            <span dir="auto" data-fit-label={fitLabel} className={cn('truncate', labelClassName)}>{getProjectDisplayLabel(project)}</span>
        </span>
    );
}

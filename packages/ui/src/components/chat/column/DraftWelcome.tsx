import React from 'react';
import { DraftProjectName } from '@/components/chat/DraftProjectName';
import { DraftTitleMount } from '../composer/input/ComposerDraftTitle';
import { keptMachineProject, machineDraftProjects } from '@/components/chat/composer/state/machineTargetOptions';
import { DraftPresetChips } from '../DraftPresetChips';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { hasRightToLeftText, isolateInsertedText } from '@/lib/i18n/textDirection';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useDraftHeading } from '../useDraftHeading';

import { draftTitleParts } from '../draftTitleParts';

const getProjectDisplayLabel = (project: { label?: string; path: string }): string => {
    const label = project.label?.trim();
    return label || formatDirectoryName(project.path);
};

const renderDraftTitle = (template: string, projectLabel: string | null): React.ReactNode => {
    if (!projectLabel) return template;
    const parts = draftTitleParts(template);
    if (!parts) return template;

    return (
        <>
            {parts.before}
            <DraftProjectName
                label={isolateInsertedText(projectLabel, hasRightToLeftText(template))}
                punctuation={parts.punctuation}
            />
            {parts.after}
        </>
    );
};

export const DraftWelcome: React.FC<{ exiting?: boolean }> = ({ exiting = false }) => {
    const mount = React.useContext(DraftTitleMount);
    const draftTarget = useSessionUIStore((state) => state.newSessionDraft.target);
    const selectedProjectId = useSessionUIStore((state) => state.newSessionDraft.selectedProjectId ?? null);
    const directoryOverride = useSessionUIStore((state) => state.newSessionDraft.directoryOverride ?? null);
    const machineProjectLabel = useNodesStore((state) => (selectedProjectId
        ? (machineDraftProjects(state.nodes, []).get(selectedProjectId) ?? keptMachineProject(selectedProjectId, directoryOverride))?.label ?? null
        : null));
    const projectLabel = useProjectsStore(React.useCallback((state) => {
        if (draftTarget === 'chat') return null;
        const projectId = selectedProjectId ?? state.activeProjectId;
        const registered = state.projects.find((candidate) => candidate.id === projectId);
        if (!registered && machineProjectLabel) return machineProjectLabel;
        const project = registered ?? state.projects[0] ?? null;
        return project ? getProjectDisplayLabel(project) : null;
    }, [draftTarget, machineProjectLabel, selectedProjectId]));
    const draftHeading = useDraftHeading(projectLabel);

    return (
        <div className={cn(
            'oc-draft-center flex min-h-0 flex-1 flex-col items-center justify-center-safe overflow-y-auto px-6 text-center transition-opacity duration-[120ms] ease-out motion-reduce:transition-none',
            exiting && 'pointer-events-none opacity-0',
        )}>
            <div ref={mount} className="peer w-full empty:hidden" />
            <h1 className="hidden w-full wrap-anywhere text-balance text-3xl font-normal tracking-tight text-foreground peer-empty:block">
                {renderDraftTitle(draftHeading, projectLabel)}
            </h1>
            <DraftPresetChips
                onSubmit={(starter) => useInputStore.getState().requestPresetSubmit(starter.submitText, starter.ref.type)}
                className="oc-draft-starters mt-8 max-w-md"
            />
        </div>
    );
};

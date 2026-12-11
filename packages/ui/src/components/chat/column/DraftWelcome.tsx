import React from 'react';
import { DraftProjectName } from '@/components/chat/DraftProjectName';
import { keptMachineProject, machineDraftProjects } from '@/components/chat/composer/state/machineTargetOptions';
import { requestDraftProjectPicker, useDraftProjectPickerOpen } from '@/components/chat/composer/state/draftProjectPickerRequest';
import { DraftPresetChips } from '../DraftPresetChips';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { hasRightToLeftText, isolateInsertedText } from '@/lib/i18n/textDirection';
import { useUIStore } from '@/stores/useUIStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useDraftHeading } from '../useDraftHeading';

const PROJECT_PLACEHOLDER = '{project}';

const getProjectDisplayLabel = (project: { label?: string; path: string }): string => {
    const label = project.label?.trim();
    return label || formatDirectoryName(project.path);
};

const renderDraftTitle = (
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
            <DraftProjectName
                label={isolateInsertedText(projectLabel, hasRightToLeftText(template))}
                trailingText={template.slice(projectIndex + PROJECT_PLACEHOLDER.length)}
                onOpenPicker={onOpenProjectPicker}
            />
        </>
    );
};

export const DraftWelcome: React.FC<{ exiting?: boolean }> = ({ exiting = false }) => {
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
    const pickerOpen = useDraftProjectPickerOpen();
    const isMobile = useUIStore((state) => state.isMobile);
    const openProjectPicker = isVSCodeRuntime() || exiting ? undefined : requestDraftProjectPicker;
    const wholeHeadingIsTarget = isMobile && Boolean(openProjectPicker);

    return (
        <div className={cn(
            'oc-draft-center flex min-h-0 flex-1 flex-col items-center justify-center-safe overflow-y-auto px-6 text-center transition-opacity duration-[120ms] ease-out motion-reduce:transition-none',
            exiting && 'pointer-events-none opacity-0',
        )}>
            <h1 className="w-full wrap-anywhere text-balance text-3xl font-normal tracking-tight text-foreground">
                {wholeHeadingIsTarget ? (
                    <button
                        type="button"
                        onClick={openProjectPicker}
                        aria-haspopup="dialog"
                        aria-expanded={pickerOpen}
                        className="relative isolate inline-block max-w-full cursor-pointer text-center before:absolute before:-inset-2 before:-z-10 before:rounded-lg hover:before:bg-[var(--interactive-hover)] focus-visible:bg-none focus-visible:before:bg-[var(--interactive-hover)]"
                    >
                        {renderDraftTitle(draftHeading, projectLabel)}
                    </button>
                ) : renderDraftTitle(draftHeading, projectLabel, openProjectPicker)}
            </h1>
            <DraftPresetChips
                onSubmit={(starter) => useInputStore.getState().requestPresetSubmit(starter.submitText, starter.ref.type)}
                className="oc-draft-starters mt-8 max-w-md"
            />
        </div>
    );
};

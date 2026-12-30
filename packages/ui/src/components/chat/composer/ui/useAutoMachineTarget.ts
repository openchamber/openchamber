import { toast } from '@/components/ui';
import { useRef } from 'react';
import { confirmAutoTarget } from '@/lib/locations/nodes-api';
import { machinesDisabled, useDraftMachineReports } from './useDraftMachineReports';
import { useI18n } from '@/lib/i18n';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function useAutoMachineTarget(enabled: boolean, directory: string | null, onDirectoryChange: (directory: string) => void) {
    const { t } = useI18n();
    const model = useConfigStore(({ currentProviderId: provider, currentModelId: id }) =>
        provider && id && !isAutoModel(provider, id) ? `${provider}/${id}` : null);
    const { current, choice, accepts, replace, refuse, loading, activityFor } = useDraftMachineReports(enabled, directory, model);
    const pending = useRef<AbortController | null>(null);

    const pick = async () => {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (!draft.open) return;
        if (!current() || !directory || !choice || !accepts(choice)) return toast.error(t('chat.chatInput.machines.autoFailed'));
        pending.current?.abort();
        const request = new AbortController();
        pending.current = request;
        const confirmed = choice.target && choice.directory ? await confirmAutoTarget(directory, model, {
            id: choice.target.kind === 'node' ? choice.target.nodeId : 'local', directory: choice.directory,
        }, request.signal).catch(error => {
            if (!request.signal.aborted && current() && machinesDisabled(error)) refuse();
            return null;
        }) : choice;
        const latest = useSessionUIStore.getState().newSessionDraft;
        if (request.signal.aborted || !current() || !latest.open || latest.draftId !== draft.draftId ||
            latest.directoryOverride !== draft.directoryOverride || latest.selectedProjectId !== draft.selectedProjectId || latest.target !== draft.target) return;
        if (!confirmed || !accepts(confirmed)) return toast.error(t('chat.chatInput.machines.autoFailed'));
        replace?.(confirmed);
        if (!confirmed.target || !confirmed.directory) {
            const reasons = confirmed.passed.map(({ name, reason }) => `${name}: ${reason}`).join('\n');
            return toast.error(t('chat.chatInput.machines.autoNone'), reasons ? { description: reasons } : undefined);
        }
        onDirectoryChange(confirmed.directory);
        toast.success(confirmed.target.kind === 'node' ? t('chat.chatInput.machines.autoPicked', { machine: confirmed.target.name }) : t('chat.chatInput.machines.autoPickedHere'));
    };
    return { choice, pick, loading, activityFor };
}

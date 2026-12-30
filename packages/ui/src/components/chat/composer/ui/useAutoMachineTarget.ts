import { toast } from '@/components/ui';
import { useMachineList } from '@/hooks/useMachineList';
import { useI18n } from '@/lib/i18n';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function useAutoMachineTarget(open: boolean, directory: string | null, onDirectoryChange: (directory: string) => void) {
    const { t } = useI18n();
    const model = useConfigStore(({ currentProviderId: provider, currentModelId: id }) =>
        provider && id && !isAutoModel(provider, id) ? `${provider}/${id}` : null);
    const { preview, activityFor } = useMachineList(open, directory, model);

    const choice = preview?.directory === directory && preview?.model === model ? preview?.choice : undefined;
    const pick = () => {
        if (!useSessionUIStore.getState().newSessionDraft.open) return;
        if (!preview?.current() || !choice) return toast.error(t('chat.chatInput.machines.autoFailed'));
        if (!choice.target || !choice.directory) {
            const reasons = choice.passed.map(({ name, reason }) => `${name}: ${reason}`).join('\n');
            return toast.error(t('chat.chatInput.machines.autoNone'), reasons ? { description: reasons } : undefined);
        }
        onDirectoryChange(choice.directory);
        toast.success(choice.target.kind === 'node' ? t('chat.chatInput.machines.autoPicked', { machine: choice.target.name }) : t('chat.chatInput.machines.autoPickedHere'));
    };
    return { choice, pick, activityFor };
}

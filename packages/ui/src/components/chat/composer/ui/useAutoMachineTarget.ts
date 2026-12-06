import React from 'react';

import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { chooseAutoTarget } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function useAutoMachineTarget(projectDirectory: string | null, onDirectoryChange: (directory: string, autoMachineProject?: string) => void) {
    const { t } = useI18n();
    const pending = React.useRef<AbortController | null>(null);
    return React.useCallback(() => {
        if (!projectDirectory) return;
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (!draft.open) return;
        pending.current?.abort();
        const controller = new AbortController();
        pending.current = controller;
        const isCurrentRuntime = captureRuntimeInstance();
        const { currentProviderId, currentModelId } = useConfigStore.getState();
        const model = currentProviderId && currentModelId && !isAutoModel(currentProviderId, currentModelId)
            ? `${currentProviderId}/${currentModelId}` : null;
        const stillSelected = () => {
            if (controller.signal.aborted || !isCurrentRuntime() || useSessionUIStore.getState().newSessionDraft !== draft) return false;
            const selected = useConfigStore.getState();
            return selected.currentProviderId === currentProviderId && selected.currentModelId === currentModelId;
        };
        void chooseAutoTarget(projectDirectory, model, controller.signal).then((choice) => {
            if (!stillSelected()) return;
            if (!choice.target || !choice.directory) {
                const reasons = choice.passed.map(({ name, reason }) => `${name}: ${reason}`).join('\n');
                toast.error(t('chat.chatInput.machines.autoNone'), reasons ? { description: reasons } : undefined);
                return;
            }
            onDirectoryChange(choice.directory, projectDirectory);
            toast.success(choice.target.kind === 'node' ? t('chat.chatInput.machines.autoPicked', { machine: choice.target.name }) : t('chat.chatInput.machines.autoPickedHere'));
        }, () => {
            if (stillSelected()) toast.error(t('chat.chatInput.machines.autoFailed'));
        });
    }, [onDirectoryChange, projectDirectory, t]);
}

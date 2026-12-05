import { nextPermissionMode, type PermissionMode } from '@/stores/utils/permissionAutoAccept';

type PermissionModeCycleArgs = {
    permissionScopeSessionId: string | null;
    newSessionDraftOpen: boolean;
    currentMode: PermissionMode;
    safetyAvailable: boolean;
    allowedModes?: readonly PermissionMode[] | null;
    setDraftPermissionMode: (mode: PermissionMode) => void;
    setSessionMode: (sessionId: string, mode: PermissionMode) => Promise<void>;
    onOpenSessionFirst: () => void;
    onToggleFailed: () => void;
};

export const cyclePermissionMode = (args: PermissionModeCycleArgs): void => {
    const {
        permissionScopeSessionId,
        newSessionDraftOpen,
        currentMode,
        safetyAvailable,
        allowedModes,
        setDraftPermissionMode,
        setSessionMode,
        onOpenSessionFirst,
        onToggleFailed,
    } = args;
    const next = nextPermissionMode(currentMode, safetyAvailable, allowedModes);

    if (!permissionScopeSessionId) {
        if (!newSessionDraftOpen) {
            onOpenSessionFirst();
            return;
        }

        setDraftPermissionMode(next);
        return;
    }

    void setSessionMode(permissionScopeSessionId, next).catch(onToggleFailed);
};

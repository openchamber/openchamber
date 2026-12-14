import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerRuntime } from '@/components/chat/composer/input/useComposerRuntime';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerPermissionSettings } from '@/components/chat/composer/input/useComposerPermissionSettings';
import type { useComposerMobileShell } from '@/components/chat/composer/input/useComposerMobileShell';
import type { useComposerMobilePanels } from '@/components/chat/composer/input/useComposerMobilePanels';
import type { useComposerExpansion } from '@/components/chat/composer/input/useComposerExpansion';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerDraftHistory } from '@/components/chat/composer/input/useComposerDraftHistory';
import { useChatSurfaceMode } from '@/components/chat/useChatSurfaceMode';
import { abortShortcutReachesComposer, isTouchOnlyInput } from '@/components/chat/composer/state/abortShortcutReach';
import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { cn } from '@/lib/utils';
import type { PermissionMode } from '@/stores/utils/permissionAutoAccept';
import { permissionModesLockLabelKey, selectPermissionModesLock, usePermissionHookStore } from '@/stores/usePermissionHookStore';
import { usePermissionModesLock } from '@/hooks/usePermissionModesLock';
import { cyclePermissionMode, handleLockedPermissionModeClick } from '@/components/chat/permissionAutoAccept';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { displayedPermissionMode, nextPermissionMode } from '@/stores/utils/permissionAutoAccept';
import { selectSafetyNetAvailable, useRoutingStore } from '@/stores/useRoutingStore';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useKeybind } from '@/hooks/useKeybind';
import { useOpenCodeStartupStore } from '@/sync/opencode-startup-gate';
import { useComposerTextValue } from '@/components/chat/composer/state/composerText';
import { toast } from '../../../../../ui/toast';
import type { useComposerEditorState } from './useComposerEditorState';

type Dependencies = {
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerFormRef' | 'composerRef'>;
    mobilePanels: Pick<ReturnType<typeof useComposerMobilePanels>, 'setMobileAttachMenuOpen'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    expansion: Pick<ReturnType<typeof useComposerExpansion>, 'isMobileExpanded'>;
    permissionSettings: Pick<ReturnType<typeof useComposerPermissionSettings>, 'pendingBtwPermissionMode' | 'setSessionMode'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'newSessionDraftOpen' | 'isBtwActive' | 'btwSessionId' | 'currentSessionId' | 'currentManagementSessionId' | 'draftPermissionMode' | 'setDraftPermissionMode' | 'abortPromptSessionId' | 'acknowledgeSessionAbort'>;
    mobileShell: Pick<ReturnType<typeof useComposerMobileShell>, 'mobileTextareaFocused' | 'mobileComposerExpanded'>;
    runtime: Pick<ReturnType<typeof useComposerRuntime>, 'isVSCode'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'isPromptHistorySearchOpen'>;
    /**
     * React reads these through `sync/use-session-permission-mode.ts` and `hooks/useEffectiveDirectory.ts`,
     * which reach the sync layer's per-event modules. The host supplies them: the permission mode the
     * session runs with (its auto-accept state) and the chat column's directory.
     */
    live: {
        sessionPermissionMode: (sessionId: string | null) => PermissionMode;
        effectiveDirectory: string | null | undefined;
    };
};

// `expansion.isMobileExpanded` and `mobileShell.mobileTextareaFocused` stay in the dependencies for
// React's callers; React passes them to useMobileViewportPin, which NSH does not run.
export function useComposerControls({
    editorState, mobilePanels, draftText, i18n, preferences, permissionSettings,
    sessionScope, mobileShell, runtime, draftHistory, live,
}: Dependencies) {
    const { composerFormRef, composerRef } = editorState;
    const { setMobileAttachMenuOpen } = mobilePanels;
    const { composerText } = draftText;
    const { t } = i18n;
    const { isMobile } = preferences;
    const { pendingBtwPermissionMode, setSessionMode } = permissionSettings;
    const {
        newSessionDraftOpen, isBtwActive, btwSessionId, currentSessionId, currentManagementSessionId,
        draftPermissionMode, setDraftPermissionMode, abortPromptSessionId, acknowledgeSessionAbort,
    } = sessionScope;
    const { mobileComposerExpanded } = mobileShell;
    const { isVSCode } = runtime;
    const { isPromptHistorySearchOpen } = draftHistory;

    // The window seam (src/host/window.ts) dispatches these to packages/ui's window listeners; the
    // composer is the root native view, which a dictation unit compares with its own.
    const toggleDictation = React.useCallback(() => {
        window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', {
            detail: { composer: composerFormRef.current },
        }));
    }, [composerFormRef]);

    const startDictation = React.useCallback(() => {
        window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', {
            detail: { composer: composerFormRef.current, startOnly: true },
        }));
    }, [composerFormRef]);

    const openMobileAttachSheet = React.useCallback(() => {
        setMobileAttachMenuOpen(true);
        composerRef.current?.blur();
    }, [composerRef, setMobileAttachMenuOpen]);

    const goalArmed = useSessionGoalArmStore((state) => state.armed);

    const [desktopDictating, setDesktopDictating] = React.useState(false);

    const goalObjectiveLength = useComposerTextValue(composerText, (text) => (goalArmed ? text.length : 0));

    const pillText = useComposerTextValue(composerText, (text) => (isMobile && !mobileComposerExpanded ? text : ''));

    const waitingForOpenCode = useOpenCodeStartupStore((state) => state.waitingSends > 0);

    const footerGapClass = 'gap-x-1.5 gap-y-0';

    const footerPaddingClass = isMobile ? 'px-1.5 py-1.5' : (isVSCode ? 'px-1.5 py-1' : 'px-2.5 py-1.5');

    const buttonSizeClass = isMobile ? 'h-8 w-8' : (isVSCode ? 'h-5 w-5' : 'h-6 w-6');

    const sendIconSizeClass = isMobile ? 'h-4 w-4' : (isVSCode ? 'h-3.5 w-3.5' : 'h-4 w-4');

    const stopIconSizeClass = isMobile ? 'h-4 w-4' : (isVSCode ? 'h-3.5 w-3.5' : 'h-4 w-4');

    const iconSizeClass = isMobile ? 'h-[18px] w-[18px]' : 'h-4 w-4';

    const iconButtonBaseClass = 'flex cursor-pointer items-center justify-center text-foreground transition-none outline-none focus:outline-none flex-shrink-0 disabled:cursor-not-allowed';

    const footerIconButtonClass = cn(iconButtonBaseClass, buttonSizeClass);

    const permissionScopeSessionId = isBtwActive ? btwSessionId : currentSessionId ?? currentManagementSessionId;

    const safetyNetAvailable = useRoutingStore(selectSafetyNetAvailable);
    const allowedPermissionModes = useEnterprisePolicyStore((state) => state.permissionModes);

    const defaultPermissionMode = useUIStore((state) => (isVSCode ? 'ask' : state.permissionDefaultMode));

    const sessionPermissionMode = live.sessionPermissionMode(permissionScopeSessionId);
    const permissionMode = isBtwActive && !btwSessionId
        ? pendingBtwPermissionMode ?? defaultPermissionMode
        : permissionScopeSessionId ? sessionPermissionMode : draftPermissionMode ?? defaultPermissionMode;

    const effectiveDirectory = live.effectiveDirectory ?? null;
    const permissionModesLock = usePermissionModesLock(effectiveDirectory);

    const shownPermissionMode = permissionModesLock ? 'ask' : displayedPermissionMode(permissionMode, safetyNetAvailable, allowedPermissionModes);

    const isPermissionAutoAcceptInteractive = Boolean(permissionScopeSessionId || newSessionDraftOpen);

    const handlePermissionModeCycle = React.useCallback(() => {
        const cycle = () => {
            if (isBtwActive && !btwSessionId && currentSessionId) {
                useBtwStore.getState().setPanelState(currentSessionId, {
                    pendingPermissionMode: nextPermissionMode(permissionMode, safetyNetAvailable, allowedPermissionModes),
                });
                return;
            }
            cyclePermissionMode({
                permissionScopeSessionId,
                newSessionDraftOpen,
                currentMode: permissionMode,
                safetyAvailable: safetyNetAvailable,
                allowedModes: allowedPermissionModes,
                setDraftPermissionMode,
                setSessionMode,
                onOpenSessionFirst: () => toast.error(t('chat.chatInput.toast.openSessionFirst')),
                onToggleFailed: () => toast.error(t('chat.chatInput.toast.togglePermissionAutoAcceptFailed')),
            });
        };
        if (permissionModesLock) {
            const runtimeKey = getRuntimeKey();
            void handleLockedPermissionModeClick({
                lock: permissionModesLock,
                effectiveDirectory,
                refreshLock: async (directory) => {
                    await usePermissionHookStore.getState().refresh(directory, { force: true });
                    if (runtimeKey !== getRuntimeKey()) return 'stale';
                    return selectPermissionModesLock(directory)(usePermissionHookStore.getState()) ?? 'unlocked';
                },
                onStillLocked: (lock) => {
                    if (runtimeKey !== getRuntimeKey()) return;
                    toast.info(t(permissionModesLockLabelKey(lock)), { id: 'permission-modes-lock' });
                },
                onUnlocked: () => {
                    if (runtimeKey !== getRuntimeKey()) return;
                    if (displayedPermissionMode(permissionMode, safetyNetAvailable, allowedPermissionModes) !== 'ask') return;
                    cycle();
                },
            });
            return;
        }
        cycle();
    }, [
        permissionModesLock,
        effectiveDirectory,
        newSessionDraftOpen,
        permissionMode,
        permissionScopeSessionId,
        safetyNetAvailable,
        allowedPermissionModes,
        isBtwActive,
        btwSessionId,
        currentSessionId,
        setDraftPermissionMode,
        setSessionMode,
        t,
    ]);

    // Registers with packages/ui's shortcut registry; in NSH no window keydown reaches it until the
    // app's keymap dispatches to the registry (see the registration).
    useKeybind('toggle_permission_auto_accept', () => {
        if (!isPermissionAutoAcceptInteractive || isPromptHistorySearchOpen) return false;
        handlePermissionModeCycle();
    });

    const chatSurfaceMode = useChatSurfaceMode();
    const isMiniChatSurface = chatSurfaceMode === 'mini-chat';

    const abortShortcutReaches = abortShortcutReachesComposer({
        surface: isBtwActive ? 'btw' : isMiniChatSurface ? 'mini-chat' : chatSurfaceMode === 'default' ? 'main' : 'unknown',
        touch: isMobile || isTouchOnlyInput(),
    });

    const prevWasAbortedRef = React.useRef(false);

    React.useEffect(() => {
        const pendingAbort = Boolean(abortPromptSessionId) && abortPromptSessionId === currentSessionId;
        if (!prevWasAbortedRef.current && pendingAbort && currentSessionId) {
            acknowledgeSessionAbort(currentSessionId);
        }
        prevWasAbortedRef.current = pendingAbort;
    }, [abortPromptSessionId, acknowledgeSessionAbort, currentSessionId, prevWasAbortedRef]);

    return {
        pillText, footerIconButtonClass, iconSizeClass, sendIconSizeClass, stopIconSizeClass,
        openMobileAttachSheet, toggleDictation, startDictation, desktopDictating, iconButtonBaseClass, goalObjectiveLength,
        footerPaddingClass, footerGapClass, abortShortcutReaches, shownPermissionMode, permissionModesLock,
        isPermissionAutoAcceptInteractive,
        handlePermissionModeCycle, setDesktopDictating, waitingForOpenCode,
    };
}

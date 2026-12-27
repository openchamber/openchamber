import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

export function useComposerSendScope(mode: 'normal' | 'shell', draftId?: number) {
    const owner = useMemo(() => ({ mode, draftId }), [mode, draftId]);
    const active = useRef<{ owner: typeof owner; signal: AbortSignal } | null>(null);
    useLayoutEffect(() => {
        const visit = new AbortController();
        active.current = { owner, signal: visit.signal };
        return () => visit.abort();
    }, [owner]);
    return useCallback(() => active.current?.owner === owner ? active.current.signal : null, [owner]);
}

export function usePromptRecovery(shellDraftKey: string | null) {
    const shell = useRef<{ key: string; recoveries: (() => void)[] } | null>(null);
    useLayoutEffect(() => {
        if (!shellDraftKey) return;
        const recoveries: (() => void)[] = [];
        shell.current = { key: shellDraftKey, recoveries };
        return () => {
            shell.current = null;
            for (const recover of recoveries) recover();
        };
    }, [shellDraftKey]);
    return useCallback((key: string | null, recover: () => void) => {
        if (shell.current?.key === key) shell.current.recoveries.push(recover);
        else recover();
    }, []);
}

import React from 'react';
import { copyTextToClipboard } from '@/lib/clipboard';
import { afterDelay } from '@/lib/timing/afterDelay';

export function useClipboardTextCopy(text: string) {
    const [copied, setCopied] = React.useState(false);
    const mounted = React.useRef(false);
    const cancelReset = React.useRef<(() => void) | undefined>(undefined);
    React.useLayoutEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            cancelReset.current?.();
        };
    }, []);
    const copy = React.useCallback(async () => {
        if (!(await copyTextToClipboard(text)).ok) return false;
        if (mounted.current) {
            setCopied(true);
            cancelReset.current?.();
            cancelReset.current = afterDelay(2000, () => setCopied(false));
        }
        return true;
    }, [text]);
    return { copy, copied };
}

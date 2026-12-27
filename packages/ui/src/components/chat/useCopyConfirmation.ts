import React from 'react';
import { useTransientFlag } from '@/hooks/useTransientFlag';

export function useCopyConfirmation() {
    const [value, setValue] = React.useState<string | null>(null);
    const [shown, show] = useTransientFlag();
    const confirm = React.useCallback((copiedValue: string) => {
        setValue(copiedValue);
        show();
    }, [show]);
    return { copied: shown ? value : null, confirm };
}

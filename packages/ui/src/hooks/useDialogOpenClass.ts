import React from 'react';

let openDialogLayers = 0;

export function useDialogOpenClass(active: boolean): void {
    React.useEffect(() => {
        if (!active || !globalThis.document) return;
        openDialogLayers += 1;
        document.documentElement.classList.add('oc-dialog-open');
        return () => {
            openDialogLayers = Math.max(0, openDialogLayers - 1);
            if (openDialogLayers === 0) {
                document.documentElement.classList.remove('oc-dialog-open');
            }
        };
    }, [active]);
}

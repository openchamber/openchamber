import React from 'react';

export function useTopLayerDialog(modal: boolean, onDismiss: () => void): (dialog: HTMLDialogElement | null) => void {
    const [dialog, setDialog] = React.useState<HTMLDialogElement | null>(null);
    const dismissRef = React.useRef(onDismiss);
    dismissRef.current = onDismiss;

    React.useLayoutEffect(() => {
        if (!dialog) return;
        if (dialog.open) dialog.close();
        if (modal) dialog.showModal();
        else dialog.show();
    }, [dialog, modal]);

    React.useEffect(() => {
        if (!dialog) return;
        const handleCancel = (event: Event) => {
            event.preventDefault();
            dismissRef.current();
        };
        dialog.addEventListener('cancel', handleCancel);
        return () => dialog.removeEventListener('cancel', handleCancel);
    }, [dialog]);

    return setDialog;
}

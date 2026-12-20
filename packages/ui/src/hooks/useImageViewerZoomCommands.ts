import React from 'react';

import { claimZoomCommands, type ZoomCommand } from '@/lib/zoomCommands';

export const useImageViewerZoomCommands = (active: boolean, onCommand: (command: ZoomCommand) => void): void => {
    const onCommandRef = React.useRef(onCommand);
    onCommandRef.current = onCommand;
    React.useEffect(() => {
        if (!active) return;
        return claimZoomCommands((command) => onCommandRef.current(command));
    }, [active]);
};

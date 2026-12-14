import React from 'react';
import type { ViewRef } from 'nsh';

// React portals a popover into the dialog its trigger sits in and bounds its collisions by the
// trigger's <main>, both found by walking the DOM up from the trigger. NSH's <Overlay> already
// renders on the root view its anchor is in (the surface, or the dialog's) and fits itself within
// the window's safe area, so there is no container to find: both stay null, which a ported
// popover reads as "use the Overlay's own", and sync records nothing.
export function usePopupContainers() {
    const sync = React.useCallback((_target: ViewRef | null) => {}, []);
    const container: ViewRef | null = null;
    const collisionBoundary: ViewRef | null = null;
    return { container, collisionBoundary, sync };
}

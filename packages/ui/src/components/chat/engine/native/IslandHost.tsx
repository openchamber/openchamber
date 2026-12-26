import React from 'react';
import { createPortal } from 'react-dom';

import type { IslandHub } from './islandHub';
import { useIslandCommit } from '@/hooks/useTranscriptList';

export const IslandHost: React.FC<{ hub: IslandHub; onCommit?: () => void }> = ({ hub, onCommit }) => {
    const islands = React.useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
    const overlays = React.useSyncExternalStore(hub.subscribe, hub.getOverlaySnapshot, hub.getOverlaySnapshot);
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);
    // external: https://react.dev/reference/react/Activity a hidden Activity drops store subscriptions, which are passive effects; insertion effects still run with its commits.
    React.useInsertionEffect(() => hub.attachHost(redraw), [hub]);
    React.useInsertionEffect(() => hub.markDrawn(islands), [hub, islands]);
    useIslandCommit(islands, onCommit);
    return <>
        {islands.map((island) => createPortal(island.element, island.node, String(island.id)))}
        {overlays.map((overlay) => <React.Fragment key={`overlay-${overlay.id}`}>{overlay.element}</React.Fragment>)}
    </>;
};

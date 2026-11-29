import React from 'react';
import { createPortal } from 'react-dom';

import type { IslandHub } from './islandHub';

export const IslandHost: React.FC<{ hub: IslandHub }> = ({ hub }) => {
    const islands = React.useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
    return <>{islands.map((island) => createPortal(island.element, island.node, String(island.id)))}</>;
};

import React from 'react';

export function usePopupContainers() {
    const [container, setContainer] = React.useState<HTMLElement | null>(null);
    const [collisionBoundary, setCollisionBoundary] = React.useState<Element | null>(null);
    const sync = React.useCallback((target: EventTarget | null) => {
        const element = target instanceof HTMLElement ? target : null;
        const dialog = element?.closest('[data-slot="dialog-content"], [role="dialog"]');
        setContainer(dialog instanceof HTMLElement ? dialog : null);
        setCollisionBoundary(element?.closest('main') ?? null);
    }, []);
    return { container, collisionBoundary, sync };
}

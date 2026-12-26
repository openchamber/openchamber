import * as React from 'react';

// external: https://react.dev/reference/react/Activity a hidden Activity sets `display: none !important` inline on its own top nodes and on those of every portal inside it, again on later commits. That drops the layout a retained chat returns with.
const keepLayout = (node: Node): void => {
    if (!(node instanceof HTMLElement) || node.style.display !== 'none' || node.style.getPropertyPriority('display') !== 'important') return;
    node.style.removeProperty('display');
    const { style } = node;
    const setProperty = style.setProperty.bind(style);
    style.setProperty = (name, value, priority) => {
        if (name !== 'display' || value !== 'none' || priority !== 'important') setProperty(name, value, priority);
    };
};

const keepLayouts = (box: HTMLElement): void => {
    for (const node of box.querySelectorAll('[style*="display"]')) keepLayout(node);
};

export const useKeptLayout = (boxRef: React.RefObject<HTMLElement | null>, hidden: boolean): void => {
    React.useInsertionEffect(() => {
        if (hidden && boxRef.current) keepLayouts(boxRef.current);
    }, [boxRef, hidden]);
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (!hidden || !box) return;
        keepLayouts(box);
        const observer = new MutationObserver((records) => {
            for (const { target } of records) keepLayout(target);
        });
        observer.observe(box, { subtree: true, attributeFilter: ['style'] });
        return () => observer.disconnect();
    }, [boxRef, hidden]);
};

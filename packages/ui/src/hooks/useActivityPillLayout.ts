import React from 'react';

interface ActivityPillLayout {
    rail: React.RefObject<HTMLElement | null>;
    disclosure: React.RefObject<HTMLButtonElement | null>;
    layoutKey: string;
    onlyDone: boolean;
    onFit: (fits: boolean) => void;
}

export function useActivityPillLayout({ rail, disclosure, layoutKey, onlyDone, onFit }: ActivityPillLayout) {
    React.useLayoutEffect(() => {
        const pill = rail.current?.querySelector<HTMLElement>('.oc-activity-pill');
        const slot = pill?.closest<HTMLElement>('[data-composer-slot]');
        if (!pill || !slot || !globalThis.ResizeObserver) return;
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.borderBoxSize[0]?.inlineSize ?? pill.offsetWidth;
            slot.style.setProperty('--oc-activity-pill-width', `${width}px`);
        });
        observer.observe(pill, { box: 'border-box' });
        return () => {
            observer.disconnect();
            slot.style.removeProperty('--oc-activity-pill-width');
        };
    }, [rail]);

    React.useLayoutEffect(() => {
        const box = rail.current;
        const pill = box?.querySelector<HTMLElement>('.oc-activity-pill');
        if (!box || !pill) return;
        const parts = Array.from(pill.querySelectorAll<HTMLElement>('[data-activity-part]'));
        const quick = pill.querySelector<HTMLElement>('.oc-activity-quick');
        const arrow = disclosure.current;
        const fit = () => {
            const available = box.clientWidth;
            if (!available) return;
            pill.removeAttribute('data-compact');
            for (const part of parts) part.removeAttribute('data-short');
            quick?.removeAttribute('hidden');
            const width = () => Array.from(pill.children).reduce((sum, child) => sum + child.getBoundingClientRect().width, 6);
            if (arrow) arrow.hidden = onlyDone;
            const fits = onlyDone && !!quick && width() <= available;
            if (arrow) arrow.hidden = fits;
            onFit(fits);
            for (let i = parts.length - 1; i > 0 && width() > available; i--) parts[i].setAttribute('data-short', '');
            if (width() > available) quick?.setAttribute('hidden', '');
            if (width() > available) pill.setAttribute('data-compact', '');
            pill.style.width = `${Math.min(available, Math.ceil(width()))}px`;
        };
        fit();
        const observer = globalThis.ResizeObserver && new ResizeObserver(fit);
        observer?.observe(box);
        return () => observer?.disconnect();
    }, [rail, disclosure, layoutKey, onlyDone, onFit]);
}

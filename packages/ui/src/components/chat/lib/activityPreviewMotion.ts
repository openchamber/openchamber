const GLIDE_MS = 220;
const GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const LIVE_ROWS_FLOOR_HOLD_PX = 96;

function currentTranslateY(element: HTMLElement): number {
    const { transform } = getComputedStyle(element);
    if (transform === '' || transform === 'none') return 0;
    return new DOMMatrixReadOnly(transform).m42;
}

export type ActivityPreviewAnchor = { element: Element; top: number };

export function activityPreviewAnchor(rows: HTMLElement | null): ActivityPreviewAnchor | undefined {
    const element = rows?.lastElementChild;
    if (!rows || !element || !rows.isConnected) return;
    return { element, top: element.getBoundingClientRect().top - rows.getBoundingClientRect().top };
}

export function glideActivityRows(rows: HTMLElement, anchor: ActivityPreviewAnchor): void {
    if (!rows.contains(anchor.element) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const relativeTop = anchor.element.getBoundingClientRect().top - rows.getBoundingClientRect().top;
    const delta = anchor.top - relativeTop;
    if (delta <= 0.5) return;
    const from = delta + currentTranslateY(rows);
    for (const animation of rows.getAnimations()) animation.cancel();
    rows.animate(
        [{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }],
        { duration: GLIDE_MS, easing: GLIDE_EASING },
    );
}

export function observeLiveRowsFloor(floor: HTMLElement, rows: HTMLElement): () => void {
    let width = rows.offsetWidth;
    const raise = () => {
        const height = rows.offsetHeight;
        const nextWidth = rows.offsetWidth;
        const resized = nextWidth !== width;
        width = nextWidth;
        const held = parseFloat(floor.style.minHeight) || 0;
        if (resized || height > held || held - height > LIVE_ROWS_FLOOR_HOLD_PX) {
            const next = `${height}px`;
            if (floor.style.minHeight !== next) floor.style.minHeight = next;
        }
    };
    raise();
    const observer = new ResizeObserver(raise);
    observer.observe(rows);
    return () => observer.disconnect();
}

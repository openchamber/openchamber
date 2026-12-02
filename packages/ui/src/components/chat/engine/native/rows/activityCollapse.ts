import { el, syncAttribute } from '../dom';

export function createActivityCollapse(): HTMLDivElement {
    return el('div', undefined, { 'data-live-activity-content': 'true' });
}

export function syncActivityCollapse(element: HTMLDivElement, expanded: boolean, id: string | undefined): void {
    syncAttribute(element, 'id', id);
    syncAttribute(element, 'aria-hidden', String(!expanded));
    syncAttribute(element, 'inert', expanded ? undefined : '');
    syncAttribute(element, 'style', expanded ? undefined : 'height: 0px; overflow: hidden;');
}

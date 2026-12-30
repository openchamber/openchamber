import { isElectronShell } from '@/lib/desktopRuntime';
import { isIMECompositionEvent } from '@/lib/ime';
import { getDropdownNavigationKey } from '@/components/ui/dropdown-navigation';

export type MenuOpenKey = 'ArrowDown' | 'ArrowUp';

export function footerMenuKey(event: KeyboardEvent): MenuOpenKey | null {
    if (event.defaultPrevented) return null;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') return isIMECompositionEvent(event) ? null : event.key;
    return getDropdownNavigationKey(event);
}

export function attachFooterMenu(anchor: HTMLElement, popup: HTMLElement | null, key?: MenuOpenKey) {
    if (!popup?.id || anchor.getAttribute('aria-controls') === popup.id) return;
    anchor.setAttribute('aria-controls', popup.id);
    if (key) queueMicrotask(() => {
        if (!popup.isConnected) return;
        const items = popup.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
        items[key === 'ArrowUp' ? items.length - 1 : 0]?.focus({ preventScroll: true });
    });
}

export function compactFooterMenu(event: MouseEvent | KeyboardEvent): 'all' | 'sheet' {
    if (!isElectronShell()) return 'sheet';
    if ('pointerType' in event && event.pointerType) return event.pointerType === 'mouse' ? 'all' : 'sheet';
    return event.detail === 0 ? 'all' : 'sheet';
}

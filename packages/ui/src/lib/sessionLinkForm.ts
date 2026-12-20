import { isDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import type { SessionLinkForm } from '@/lib/sessionLinks';

export const resolveSessionLinkForm = (): SessionLinkForm | null => {
    if (isVSCodeRuntime()) return null;
    if (isDesktopShell() || isCapacitorApp()) return { kind: 'deep-link' };
    return { kind: 'web', origin: window.location.origin, pathname: window.location.pathname };
};

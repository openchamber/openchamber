import { onEachFrame } from '@/lib/timing/onEachFrame';

const deferredToolBodyMounts: Array<{ active: boolean; fn: () => void }> = [];
let scheduled = false;

const flushDeferredToolBodyMounts = () => {
    while (deferredToolBodyMounts.length > 0) {
        const item = deferredToolBodyMounts.pop();
        if (!item) {
            break;
        }
        if (item.active) {
            item.fn();
            break;
        }
    }

    scheduled = deferredToolBodyMounts.length > 0;
    return scheduled;
};

export const scheduleDeferredToolBodyMount = (fn: () => void) => {
    if (!globalThis.window) {
        fn();
        return () => undefined;
    }

    const item = { active: true, fn };
    deferredToolBodyMounts.push(item);

    if (!scheduled) {
        scheduled = true;
        let firstFrame = true;
        onEachFrame(() => {
            if (!firstFrame) return flushDeferredToolBodyMounts();
            firstFrame = false;
            return true;
        });
    }

    return () => {
        item.active = false;
    };
};

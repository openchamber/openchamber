import { publishStickyRowOffset } from '../lib/turns/stickyPrompt';

type StickySlot = { readonly sticky: boolean; readonly carrier: HTMLElement };

export const publishStickyOffsets = (slots: readonly StickySlot[], scroller: HTMLElement): void => {
    const scrollerTop = scroller.getBoundingClientRect().top;
    for (let index = 0; index < slots.length; index += 1) {
        const slot = slots[index];
        if (!slot.sticky) continue;
        const next = slots[index + 1];
        if (!next) {
            publishStickyRowOffset(slot.carrier, 0);
            continue;
        }
        const height = slot.carrier.offsetHeight;
        const nextTop = next.carrier.getBoundingClientRect().top - scrollerTop;
        publishStickyRowOffset(slot.carrier, Math.max(0, Math.min(height, Math.round(height - nextTop))));
    }
};

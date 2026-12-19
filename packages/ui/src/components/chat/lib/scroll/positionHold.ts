import { onEachFrame } from '@/lib/timing/onEachFrame';
import { ANCHOR_HOLD_MAX_FRAMES, ANCHOR_HOLD_STABLE_FRAMES, type ViewportAnchorAlignment } from './messageViewportAnchor';

const INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export const holdPosition = ({ node, messageId, first, align, isCurrent, waitForRow, onSettled, onInput, onLost, onFinish }: {
    node: HTMLElement;
    messageId: string;
    first: ViewportAnchorAlignment;
    align: () => ViewportAnchorAlignment;
    isCurrent: () => boolean;
    waitForRow: boolean;
    onSettled: () => void;
    onInput: () => void;
    onLost: () => void;
    onFinish: () => void;
}) => {
    let frames = 0;
    let stable = first === 'aligned' ? 1 : 0;
    let readyStable = 0;
    let settled = false;
    let finished = false;
    const settle = () => {
        if (settled) return;
        settled = true;
        onSettled();
    };
    const finish = () => {
        if (finished) return;
        finished = true;
        cancelFrames();
        for (const name of INPUT_EVENTS) node.removeEventListener(name, input);
        onFinish();
    };
    const input = () => {
        onInput();
        finish();
    };
    for (const name of INPUT_EVENTS) node.addEventListener(name, input, { passive: true });
    const step = () => {
        if (!isCurrent()) {
            finish();
            return false;
        }
        const result = align();
        frames += 1;
        stable = result === 'aligned' ? stable + 1 : 0;
        if (stable >= 2) settle();
        const loading = node.querySelector(`[data-message-id="${CSS.escape(messageId)}"] [data-chat-quote-pending]`) !== null;
        readyStable = result === 'aligned' && !loading ? readyStable + 1 : 0;
        const expired = frames >= ANCHOR_HOLD_MAX_FRAMES;
        if (expired || readyStable >= ANCHOR_HOLD_STABLE_FRAMES || (result === 'missing' && !waitForRow)) {
            if (result !== 'missing') settle();
            finish();
            if (!settled) onLost();
            return false;
        }
        return !finished;
    };
    if (first === 'aligned') settle();
    const cancelFrames = onEachFrame(step);
    return { cancel: finish };
};

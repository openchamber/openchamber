import * as React from 'react';
import { msSinceInput, pressedWithoutPointer } from '@/lib/input/readerInput';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onIdle } from '@/lib/timing/onIdle';

const REST_DELAY_MS = 3000;
const WITHDRAW_DELAY_MS = 30_000;
const EXPOSE_DELAY_MS = 300;
const EXPOSE_DEADLINE_MS = 3000;
const CALM_MS = 1000;
const CALM_CHECK_MS = 500;
const IDLE_TIMEOUT_MS = 1000;

const reachesHiddenText = (event: KeyboardEvent): boolean => (
    event.key === 'Tab' || ((event.metaKey || event.ctrlKey) && ['KeyA', 'KeyF'].includes(event.code))
);

const whenCalm = (delayMs: number, deadlineMs: number, run: () => void): (() => void) => {
    const startedAt = performance.now();
    let cancel = () => {};
    const check = () => {
        if (msSinceInput() >= CALM_MS || performance.now() - startedAt >= deadlineMs) cancel = onIdle(run, IDLE_TIMEOUT_MS, 1);
        else cancel = afterDelay(CALM_CHECK_MS, check);
    };
    cancel = afterDelay(delayMs, check);
    return () => cancel();
};

const useUnreachable = (boxRef: React.RefObject<HTMLElement | null>, hidden: boolean): void => {
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (!hidden || !box) return;
        const dropFocus = () => {
            const { activeElement } = document;
            if (activeElement instanceof HTMLElement && box.contains(activeElement)) activeElement.blur();
        };
        const seal = (event: KeyboardEvent) => {
            if (reachesHiddenText(event)) box.inert = true;
        };
        const leaveOutOfCopy = () => {
            if (window.getSelection()?.containsNode(box, true)) box.style.userSelect = 'none';
        };
        dropFocus();
        box.addEventListener('focusin', dropFocus);
        window.addEventListener('keydown', seal, { capture: true });
        document.addEventListener('copy', leaveOutOfCopy, { capture: true });
        return () => {
            box.removeEventListener('focusin', dropFocus);
            window.removeEventListener('keydown', seal, { capture: true });
            document.removeEventListener('copy', leaveOutOfCopy, { capture: true });
            box.style.removeProperty('user-select');
            box.inert = false;
        };
    }, [boxRef, hidden]);
};

const useRest = (boxRef: React.RefObject<HTMLElement | null>, hidden: boolean, revision: number): void => {
    const [rested, setRested] = React.useState(false);
    const resting = hidden && rested;
    const pausedRef = React.useRef<Animation[]>([]);
    React.useEffect(() => {
        if (hidden) return afterDelay(REST_DELAY_MS, () => setRested(true));
        setRested(false);
    }, [hidden]);
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (!resting || !box) return;
        box.style.width = `${box.offsetWidth}px`;
        return () => {
            box.style.removeProperty('width');
            for (const animation of pausedRef.current.splice(0)) animation.play();
        };
    }, [boxRef, resting]);
    React.useEffect(() => {
        if (!resting) return;
        for (const animation of boxRef.current?.getAnimations?.({ subtree: true }) ?? []) {
            if (animation.playState !== 'running') continue;
            animation.pause();
            pausedRef.current.push(animation);
        }
    }, [boxRef, resting, revision]);
};

export const useWithdrawnChat = (boxRef: React.RefObject<HTMLElement | null>, hidden: boolean, revision: number): boolean => {
    const [withdrawn, setWithdrawn] = React.useState(hidden);
    useUnreachable(boxRef, hidden);
    useRest(boxRef, hidden, revision);
    React.useLayoutEffect(() => {
        if (withdrawn !== hidden && pressedWithoutPointer()) setWithdrawn(hidden);
    }, [hidden, withdrawn]);
    React.useEffect(() => {
        if (withdrawn === hidden) return;
        const settle = () => setWithdrawn(hidden);
        const cancel = whenCalm(hidden ? WITHDRAW_DELAY_MS : EXPOSE_DELAY_MS, hidden ? Infinity : EXPOSE_DEADLINE_MS, settle);
        if (hidden) return cancel;
        const box = boxRef.current;
        const onTab = (event: KeyboardEvent) => { if (event.key === 'Tab') settle(); };
        box?.addEventListener('focusin', settle);
        window.addEventListener('keydown', onTab, { capture: true });
        return () => {
            cancel();
            box?.removeEventListener('focusin', settle);
            window.removeEventListener('keydown', onTab, { capture: true });
        };
    }, [boxRef, hidden, withdrawn]);
    return withdrawn;
};

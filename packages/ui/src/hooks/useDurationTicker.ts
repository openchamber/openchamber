
import React from 'react';

import { ClockPausedContext } from './clockPausedContext';
import { everyDelay } from '@/lib/timing/everyDelay';

const TICK_MS = 250;
const SECOND_TICKS = 1000 / TICK_MS;

type Subscriber = { every: number; notify: (now: number, step: number) => void };

const subscribers = new Set<Subscriber>();
let tick = 0;
let cancelTimer: (() => void) | undefined;
let timerTicks = 0;

const stepOf = (every: number): number => Math.floor(tick / every);

const onTimer = () => {
    tick = (Math.floor(tick / timerTicks) + 1) * timerTicks;
    const now = Date.now();
    subscribers.forEach((subscriber) => {
        if (tick % subscriber.every === 0) subscriber.notify(now, stepOf(subscriber.every));
    });
};

const syncTimer = () => {
    if (!globalThis.window) return;
    let wanted = 0;
    subscribers.forEach((subscriber) => {
        wanted = wanted === 0 ? subscriber.every : Math.min(wanted, subscriber.every);
    });
    if (wanted === 0) tick = 0;
    if (wanted === timerTicks) return;
    cancelTimer?.();
    cancelTimer = wanted === 0 ? undefined : everyDelay(wanted * TICK_MS, onTimer);
    timerTicks = wanted;
};

const subscribe = (subscriber: Subscriber): (() => void) => {
    subscribers.add(subscriber);
    subscriber.notify(Date.now(), stepOf(subscriber.every));
    syncTimer();
    return () => {
        subscribers.delete(subscriber);
        syncTimer();
    };
};

const useClockStep = (active: boolean, every: number): number => {
    const paused = React.useContext(ClockPausedContext);
    const running = active && !paused;
    const [step, setStep] = React.useState(() => stepOf(every));

    React.useEffect(() => {
        if (!running) return;
        return subscribe({ every, notify: (_now, next) => setStep(next) });
    }, [running, every]);

    return step;
};

export const subscribeDurationTicker = (notify: (now: number, step: number) => void): (() => void) =>
    subscribe({ every: SECOND_TICKS, notify });

export const useDurationTickerNow = (active: boolean): number => {
    const paused = React.useContext(ClockPausedContext);
    const running = active && !paused;
    const [now, setNow] = React.useState(() => Date.now());

    React.useEffect(() => {
        if (!running) return;
        return subscribeDurationTicker(setNow);
    }, [running]);

    return now;
};

export const useOnDurationTick = (active: boolean, onTick: (now: number) => void): void => {
    const paused = React.useContext(ClockPausedContext);
    const running = active && !paused;
    React.useLayoutEffect(() => {
        if (!running) return;
        return subscribeDurationTicker(onTick);
    }, [running, onTick]);
};

const MINUTE_MS = 60_000;

export const useMinuteTickerNow = (active: boolean): number => {
    const paused = React.useContext(ClockPausedContext);
    const running = active && !paused;
    const [now, setNow] = React.useState(() => Date.now());

    React.useEffect(() => {
        if (!running) return;
        return subscribe({
            every: SECOND_TICKS,
            notify: (next) => setNow((current) => (Math.floor(current / MINUTE_MS) === Math.floor(next / MINUTE_MS) ? current : next)),
        });
    }, [running]);

    return now;
};

export const useWaitingBlink = (active: boolean): string | undefined => {
    const second = useClockStep(active, SECOND_TICKS);
    return active && second % 2 === 1 ? 'waiting-dim' : undefined;
};

export const useWaitingPhase = (active: boolean, count: number): number => {
    const second = useClockStep(active, SECOND_TICKS);
    return active ? second % count : 0;
};

export const useClockBeat = (active: boolean): number => useClockStep(active, 1);

export const useSpinnerPhase = (active: boolean, count: number): number => {
    const step = useClockBeat(active);
    return active ? step % count : 0;
};

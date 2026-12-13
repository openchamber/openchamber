import { onNextFrame } from '@/lib/timing/onNextFrame';

export type SpringState = { readonly value: number; readonly velocity: number };

const MAX_STEP_S = 0.05;
const REST_DISTANCE = 0.5;
const REST_VELOCITY = 20;

export const springOmega = (durationS: number): number => (2 * Math.PI) / durationS;

export const stepCriticalSpring = (state: SpringState, target: number, omega: number, dtS: number): SpringState => {
    const dt = Math.min(MAX_STEP_S, Math.max(0, dtS));
    const offset = state.value - target;
    const carried = state.velocity + omega * offset;
    const decay = Math.exp(-omega * dt);
    return {
        value: target + (offset + carried * dt) * decay,
        velocity: (state.velocity - omega * carried * dt) * decay,
    };
};

export const springAtRest = (state: SpringState, target: number): boolean => (
    Math.abs(state.value - target) < REST_DISTANCE && Math.abs(state.velocity) < REST_VELOCITY
);

export type FrameTask = {
    readonly read?: (time: number) => void;
    readonly write?: (time: number) => void;
};

export type FrameLoop = {
    request: (task: FrameTask) => () => void;
};

export const createFrameLoop = (requestFrame: (run: (time: number) => void) => () => void): FrameLoop => {
    let queued: FrameTask[] = [];
    let cancel: (() => void) | null = null;
    const run = (time: number) => {
        cancel = null;
        const tasks = queued;
        queued = [];
        for (const task of tasks) task.read?.(time);
        for (const task of tasks) task.write?.(time);
    };
    return {
        request: (task) => {
            if (!queued.includes(task)) queued.push(task);
            cancel ??= requestFrame(run);
            return () => {
                queued = queued.filter((candidate) => candidate !== task);
                if (queued.length === 0) {
                    cancel?.();
                    cancel = null;
                }
            };
        },
    };
};

export const frameLoop: FrameLoop = createFrameLoop((run) => onNextFrame(run));

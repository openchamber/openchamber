import type { Message } from '@/lib/opencode/model';

import { isBackgroundReportEntry, isSkippedTimelineRole, isStepReport } from './timelineRoles';

const stepWasRunningAt = (step: Message, at: number): boolean => {
    if (step.role !== 'assistant' || step.finish !== 'stop') return true;
    return step.time.completed !== undefined && at <= step.time.completed;
};

const stepRanAt = (step: Message, at: number): boolean => {
    if (step.role !== 'assistant') return false;
    if (step.time.completed === undefined) return step.finish === undefined && step.error === undefined;
    return at <= step.time.completed;
};

const runGoesOn = (step: Message): boolean => (
    step.role === 'assistant' && step.finish !== 'stop' && step.finish !== 'error' && step.error === undefined && step.closedLocally !== true
);

export const createRunTracker = <T>(infoOf: (step: T) => Message) => {
    let last: T | null = null;
    let queued: T | null = null;
    let goesOn = false;
    let promptAtBoundary = false;
    const stepAt = (at: number): T | null => {
        if (last && stepWasRunningAt(infoOf(last), at)) return last;
        return queued && stepRanAt(infoOf(queued), at) ? queued : null;
    };
    return {
        get last() { return last; },
        get holdsReports() { return goesOn && promptAtBoundary && last === null; },
        stepAt,
        reportStepAt(at: number): T | null {
            if (!goesOn) return null;
            const step = stepAt(at);
            return step && runGoesOn(infoOf(step)) ? step : null;
        },
        step(next: T) {
            last = next;
            queued = null;
            goesOn = true;
            promptAtBoundary = false;
        },
        prompt(at: number) {
            const running = last && stepRanAt(infoOf(last), at) ? last : queued;
            promptAtBoundary = goesOn && (last === null ? promptAtBoundary : runGoesOn(infoOf(last)));
            last = null;
            queued = running;
        },
        idle() {
            goesOn = false;
            promptAtBoundary = false;
        },
        end() {
            last = null;
            queued = null;
            goesOn = false;
            promptAtBoundary = false;
        },
    };
};

export type RunTracker<T> = ReturnType<typeof createRunTracker<T>>;

export const observeRun = <T>(run: RunTracker<T>, info: Message, step: () => T): void => {
    if (isBackgroundReportEntry(info)) run.end();
    else if (info.role === 'user') run.prompt(info.time.created);
    else if (info.role === 'assistant') run.step(step());
    else if (info.role === 'idle') run.idle();
    else if (!isSkippedTimelineRole(info.role)) run.end();
};

export type ReportFold = 'step' | 'prompt';

export const reportFoldOf = <T>(run: RunTracker<T>, info: Message): ReportFold | null => {
    if (!isStepReport(info)) return null;
    if (run.reportStepAt(info.time.created)) return 'step';
    return run.holdsReports ? 'prompt' : null;
};

export const createReportFolds = () => {
    const run = createRunTracker((step: Message) => step);
    return (info: Message): ReportFold | null => {
        const fold = reportFoldOf(run, info);
        if (!fold) observeRun(run, info, () => info);
        return fold;
    };
};

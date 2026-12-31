import type { ControlInput } from './contracts.js';
import type { createScheduledTaskService } from '../scheduled-tasks/service.js';
type ScheduledTaskService = ReturnType<typeof createScheduledTaskService>;
export type AcceptedScheduledTaskService = Omit<ScheduledTaskService, 'projectOfTask'> & Partial<Pick<ScheduledTaskService, 'projectOfTask'>>;
export declare function scheduleProject(service: AcceptedScheduledTaskService, taskId: string | null, input: ControlInput, contextDirectory: ControlInput['directory']): Promise<string>;
interface TaskExecution {
    prompt: string;
    check?: string;
    checkOnChange?: boolean;
    providerID?: string;
    modelID?: string;
    agent?: string;
    variant?: string;
    useDefaults?: boolean;
    goalEnabled?: boolean;
    goalTokenBudget?: number;
    permissionAutoAccept?: boolean;
}
type TaskSchedule = {
    kind: 'daily';
    times: string[];
    timezone?: string;
} | {
    kind: 'weekly';
    times: string[];
    weekdays: number[];
    timezone?: string;
} | {
    kind: 'once';
    date: string;
    time: string;
    timezone?: string;
} | {
    kind: 'cron';
    cron: string | null;
    timezone?: string;
};
export interface ControlTask {
    id?: string;
    loopFile?: string;
    name: string;
    enabled: boolean;
    schedule: TaskSchedule;
    execution: TaskExecution;
    targetSessionId?: unknown;
    runInWorktree?: unknown;
    cleanupWorktree?: unknown;
    baseBranch?: string | null;
}
export declare const buildScheduledTask: (input: ControlInput) => ControlTask;
export declare const patchScheduledTask: (existing: ControlTask & {
    id: string;
}, input: ControlInput) => ControlTask;
export {};

import { z } from 'zod';
import type { PlanLinks, NoteOrigin, PlanSessions, ProjectNote, ProjectTodo, StoredContext, StoredPlan } from './contracts.js';
export declare const withoutKey: <T extends object>(record: T, key: keyof T) => T;
export declare const withLinks: <T extends object>(record: T, { planId, dependsOn }: {
    planId?: string | null | undefined;
    dependsOn?: string[] | undefined;
}) => T & PlanLinks;
export declare const withoutRemovedDependencies: (previous: ProjectTodo[], next: ProjectTodo[]) => ProjectTodo[];
export declare const withPlanUnlinked: <T extends StoredContext>(context: T, planId: string) => T;
export declare const optionalTextInput: z.ZodOptional<z.ZodString>;
export declare const completedInput: z.ZodBoolean;
export declare const planIdInput: z.ZodOptional<z.ZodNullable<z.ZodString>>;
export declare const dependsOnInput: z.ZodOptional<z.ZodArray<z.ZodString>>;
export declare const clampLength: (value: string, maxLength: number) => string;
export declare const noteOriginInput: z.ZodPipe<z.ZodUnknown, z.ZodTransform<NoteOrigin | null, unknown>>;
export declare const notesInput: z.ZodPipe<z.ZodTuple<[z.ZodUnknown, z.ZodNumber], null>, z.ZodTransform<ProjectNote[], [unknown, number]>>;
export declare const todosInput: z.ZodPipe<z.ZodTuple<[z.ZodUnknown, z.ZodNumber], null>, z.ZodTransform<ProjectTodo[], [unknown, number]>>;
export declare const planTitleInput: z.ZodPipe<z.ZodUnknown, z.ZodTransform<string, unknown>>;
export declare const parsePlanMarkdown: (raw: string) => {
    title: string;
    body: string;
};
export declare const formatPlanMarkdown: (title: string, body: string) => string;
export declare const slugifyPlanTitle: (value: string) => string;
export declare const planLinksInput: z.ZodPipe<z.ZodTuple<[z.ZodUnknown, z.ZodNumber], null>, z.ZodTransform<StoredPlan[], [unknown, number]>>;
export declare const planSessionsInput: z.ZodPipe<z.ZodUnknown, z.ZodTransform<PlanSessions, unknown>>;

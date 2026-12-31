import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';
declare const sidebarSectionSchema: z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"builtin">;
    id: z.ZodEnum<{
        [x: string]: string;
    }>;
}, z.core.$strip>, z.ZodObject<{
    kind: z.ZodLiteral<"custom">;
    id: z.ZodString;
    name: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    grouping: z.ZodCatch<z.ZodEnum<{
        project: "project";
        time: "time";
    }>>;
    filter: z.ZodCatch<z.ZodObject<{
        states: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[], unknown[]>>>>;
        work: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("done" | "in-work")[], unknown[]>>>>;
        pins: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
        kinds: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[], unknown[]>>>>;
        links: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("goal" | "issue" | "plan" | "pr" | "tracker")[], unknown[]>>>>;
        projectIds: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
        folders: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
        activity: z.ZodOptional<z.ZodCatch<z.ZodEnum<{
            any: "any";
            stalled: "stalled";
            today: "today";
            "two-days": "two-days";
            week: "week";
        }>>>;
        text: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodUnion<readonly [z.ZodPipe<z.ZodString, z.ZodTransform<string[], string>>, z.ZodArray<z.ZodUnknown>]>, z.ZodTransform<string[], unknown[] | string[]>>>>;
        exclude: z.ZodCatch<z.ZodOptional<z.ZodObject<{
            states: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[], unknown[]>>>>;
            work: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("done" | "in-work")[], unknown[]>>>>;
            pins: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
            kinds: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[], unknown[]>>>>;
            links: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<("goal" | "issue" | "plan" | "pr" | "tracker")[], unknown[]>>>>;
            projectIds: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
            folders: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<string[], unknown[]>>>>;
            activity: z.ZodOptional<z.ZodCatch<z.ZodEnum<{
                any: "any";
                stalled: "stalled";
                today: "today";
                "two-days": "two-days";
                week: "week";
            }>>>;
            text: z.ZodOptional<z.ZodCatch<z.ZodPipe<z.ZodUnion<readonly [z.ZodPipe<z.ZodString, z.ZodTransform<string[], string>>, z.ZodArray<z.ZodUnknown>]>, z.ZodTransform<string[], unknown[] | string[]>>>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    claims: z.ZodCatch<z.ZodBoolean>;
    hideWhenEmpty: z.ZodCatch<z.ZodBoolean>;
}, z.core.$strip>]>;
export type SidebarSection = z.infer<typeof sidebarSectionSchema>;
export declare const sanitizeSidebarSections: (entries: readonly JsonValue[] | readonly unknown[]) => ({
    kind: "builtin";
    id: string;
} | {
    kind: "custom";
    id: string;
    name: string;
    grouping: "project" | "time";
    filter: {
        states?: ("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[] | undefined;
        work?: ("done" | "in-work")[] | undefined;
        pins?: string[] | undefined;
        kinds?: ("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[] | undefined;
        links?: ("goal" | "issue" | "plan" | "pr" | "tracker")[] | undefined;
        projectIds?: string[] | undefined;
        folders?: string[] | undefined;
        activity?: "any" | "stalled" | "today" | "two-days" | "week" | undefined;
        text?: string[] | undefined;
        exclude?: {
            states?: ("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[] | undefined;
            work?: ("done" | "in-work")[] | undefined;
            pins?: string[] | undefined;
            kinds?: ("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[] | undefined;
            links?: ("goal" | "issue" | "plan" | "pr" | "tracker")[] | undefined;
            projectIds?: string[] | undefined;
            folders?: string[] | undefined;
            activity?: "any" | "stalled" | "today" | "two-days" | "week" | undefined;
            text?: string[] | undefined;
        } | undefined;
    };
    claims: boolean;
    hideWhenEmpty: boolean;
})[];
export declare const keepOmittedBuiltinSections: (stored: SidebarSection[], incoming: SidebarSection[]) => ({
    kind: "builtin";
    id: string;
} | {
    kind: "custom";
    id: string;
    name: string;
    grouping: "project" | "time";
    filter: {
        states?: ("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[] | undefined;
        work?: ("done" | "in-work")[] | undefined;
        pins?: string[] | undefined;
        kinds?: ("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[] | undefined;
        links?: ("goal" | "issue" | "plan" | "pr" | "tracker")[] | undefined;
        projectIds?: string[] | undefined;
        folders?: string[] | undefined;
        activity?: "any" | "stalled" | "today" | "two-days" | "week" | undefined;
        text?: string[] | undefined;
        exclude?: {
            states?: ("failed" | "looks-done" | "needs-answer" | "running" | "unread" | "waiting-on-you")[] | undefined;
            work?: ("done" | "in-work")[] | undefined;
            pins?: string[] | undefined;
            kinds?: ("lead" | "run" | "scheduled" | "session" | "space" | "worktree")[] | undefined;
            links?: ("goal" | "issue" | "plan" | "pr" | "tracker")[] | undefined;
            projectIds?: string[] | undefined;
            folders?: string[] | undefined;
            activity?: "any" | "stalled" | "today" | "two-days" | "week" | undefined;
            text?: string[] | undefined;
        } | undefined;
    };
    claims: boolean;
    hideWhenEmpty: boolean;
})[];
export declare const sanitizeSidebarSettings: (candidate: SettingsDocument, result: SanitizedSettings) => void;
export {};

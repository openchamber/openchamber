import { z } from 'zod';
export declare const sidebarSectionFilterSchema: z.ZodCatch<z.ZodObject<{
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

import { z } from 'zod';
declare const projectSchema: z.ZodObject<{
    projectId: z.ZodOptional<z.ZodString>;
    directory: z.ZodString;
    name: z.ZodString;
    icon: z.ZodOptional<z.ZodString>;
    color: z.ZodOptional<z.ZodString>;
    identity: z.ZodNullable<z.ZodString>;
    identityUnread: z.ZodOptional<z.ZodBoolean>;
    prefix: z.ZodOptional<z.ZodString>;
    worktreesUnread: z.ZodOptional<z.ZodBoolean>;
    defaultBranch: z.ZodNullable<z.ZodString>;
    worktrees: z.ZodArray<z.ZodObject<{
        directory: z.ZodString;
        branch: z.ZodNullable<z.ZodString>;
        title: z.ZodOptional<z.ZodString>;
        pinnedAt: z.ZodOptional<z.ZodNumber>;
        pinList: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const sidebarSchema: z.ZodObject<{
    sections: z.ZodArray<z.ZodUnknown>;
    hiddenSections: z.ZodArray<z.ZodString>;
}, z.core.$strip>;
export declare const projectsSchema: z.ZodObject<{
    projects: z.ZodArray<z.ZodObject<{
        projectId: z.ZodOptional<z.ZodString>;
        directory: z.ZodString;
        name: z.ZodString;
        icon: z.ZodOptional<z.ZodString>;
        color: z.ZodOptional<z.ZodString>;
        identity: z.ZodNullable<z.ZodString>;
        identityUnread: z.ZodOptional<z.ZodBoolean>;
        prefix: z.ZodOptional<z.ZodString>;
        worktreesUnread: z.ZodOptional<z.ZodBoolean>;
        defaultBranch: z.ZodNullable<z.ZodString>;
        worktrees: z.ZodArray<z.ZodObject<{
            directory: z.ZodString;
            branch: z.ZodNullable<z.ZodString>;
            title: z.ZodOptional<z.ZodString>;
            pinnedAt: z.ZodOptional<z.ZodNumber>;
            pinList: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    sidebar: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        sections: z.ZodArray<z.ZodUnknown>;
        hiddenSections: z.ZodArray<z.ZodString>;
    }, z.core.$strip>>>;
    chatsRoots: z.ZodCatch<z.ZodOptional<z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>>>;
}, z.core.$strip>;
export type NodeProjectEntry = z.infer<typeof projectSchema>;
export type NodeSidebarEntry = z.infer<typeof sidebarSchema>;
export {};

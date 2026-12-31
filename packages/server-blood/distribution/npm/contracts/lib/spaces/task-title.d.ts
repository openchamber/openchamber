import { z } from 'zod';
export declare const SPACE_TASK_TITLE_EVENT = "openchamber:space-task-title.updated";
export declare const SPACE_TASK_TITLE_ROUTE = "/api/openchamber/space-task-title";
export declare const spaceTaskTitleSchema: z.ZodObject<{
    title: z.ZodString;
    by: z.ZodEnum<{
        agent: "agent";
        user: "user";
    }>;
}, z.core.$strip>;
export declare const sanitizeSpaceTaskTitle: <Value>(value: Value) => string;
export interface InsideSpaceTaskNamingOptions {
    agentFile: string;
    userFile: string;
    announce: (event: {
        type: string;
        properties: {
            spaceId: string;
            title: string;
        };
    }) => void;
}
export declare const createInsideSpaceTaskNaming: ({ agentFile, userFile, announce }: InsideSpaceTaskNamingOptions) => {
    read: () => Promise<{
        title: string;
    }>;
    name: (directory: string, title: string) => Promise<{
        task: string;
        title: string;
        named: boolean;
        reason: string;
    } | {
        reason?: undefined;
        task: string;
        title: string;
        named: boolean;
    } | null>;
};

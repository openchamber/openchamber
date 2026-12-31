import { z } from 'zod';
export declare const MAX_TRIGGERS = 10;
export declare const PR_EVENT = "pr";
declare const argsSchema: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
declare const cronTriggerSchema: z.ZodObject<{
    cron: z.ZodString;
    timezone: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
declare const eventTriggerSchema: z.ZodObject<{
    event: z.ZodString;
    args: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
}, z.core.$strict>;
declare const webhookTriggerSchema: z.ZodObject<{
    webhook: z.ZodEnum<{
        generic: "generic";
        github: "github";
        gitlab: "gitlab";
        linear: "linear";
        sentry: "sentry";
        standard: "standard";
        stripe: "stripe";
    }>;
    events: z.ZodOptional<z.ZodArray<z.ZodString>>;
    deliveryHeader: z.ZodOptional<z.ZodString>;
    readOnly: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>;
declare const triggersSchema: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
    cron: z.ZodString;
    timezone: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodString;
    args: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
}, z.core.$strict>, z.ZodObject<{
    webhook: z.ZodEnum<{
        generic: "generic";
        github: "github";
        gitlab: "gitlab";
        linear: "linear";
        sentry: "sentry";
        standard: "standard";
        stripe: "stripe";
    }>;
    events: z.ZodOptional<z.ZodArray<z.ZodString>>;
    deliveryHeader: z.ZodOptional<z.ZodString>;
    readOnly: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>]>>;
export type CronTrigger = z.output<typeof cronTriggerSchema>;
export type WebhookTrigger = z.output<typeof webhookTriggerSchema>;
export type EventTrigger = z.output<typeof eventTriggerSchema>;
export type TriggerArgs = z.output<typeof argsSchema>;
export type WorkflowTrigger = z.output<typeof triggersSchema>[number];
export type TriggerDetails = Record<string, z.output<ReturnType<typeof z.json>>>;
export type TriggerPayload = {
    kind: 'cron';
    cron: string;
    timezone: string | null;
    scheduledFor: string;
} | (TriggerDetails & {
    kind: 'event';
    source: string;
    args: TriggerArgs;
    description: string;
}) | (TriggerDetails & {
    kind: 'webhook';
});
export interface WorkflowTriggerMeta {
    triggers: WorkflowTrigger[];
    concurrency: number;
}
export declare class WorkflowTriggerError extends Error {
}
export declare const isCronTrigger: (trigger: WorkflowTrigger) => trigger is CronTrigger;
export declare const isWebhookTrigger: (trigger: WorkflowTrigger) => trigger is WebhookTrigger;
export declare const isEventTrigger: (trigger: WorkflowTrigger) => trigger is EventTrigger;
export declare const webhookTriggerOf: (triggers: WorkflowTrigger[]) => {
    index: number;
    trigger: {
        webhook: "generic" | "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe";
        events?: string[] | undefined;
        deliveryHeader?: string | undefined;
        readOnly: boolean;
    };
} | null;
export declare const nextCronFire: (trigger: CronTrigger, nowMs: number) => any;
export declare const readTriggerMeta: (meta: {
    triggers?: unknown;
    concurrency?: unknown;
}) => WorkflowTriggerMeta;
export {};

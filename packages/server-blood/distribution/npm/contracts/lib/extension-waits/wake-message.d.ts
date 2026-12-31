import type { z } from 'zod';
import type { waitArgsSchema } from '@openchamber/sdk/schemas';
export interface WaitSubject {
    title: string;
    label: string | null;
}
export interface WaitWake {
    outcome: 'fired' | 'ended';
    summary: string;
    messageID: string | null;
}
export interface WakingWait extends WaitSubject {
    id: string;
    guestId: string | null;
    type: string;
    args: WaitArgs;
    wake: WaitWake;
}
export type WaitArgs = z.output<ReturnType<typeof waitArgsSchema>>;
export declare const EXTENSION_WAIT_SOURCE = "openchamber-wait";
export declare const subjectOf: (wait: WaitSubject) => string;
export declare const buildWakeMessage: (wait: WakingWait, source: string, builtIn: string | null) => {
    text: string;
    description: string;
    metadata: {
        source: string;
        waitId: string;
        extension: string | null;
        type: string;
        title: string;
        label: string | null;
        outcome: "ended" | "fired";
        minutes: any;
        subject: string;
        summary: string;
    };
};

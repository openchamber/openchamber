/// <reference path="../scheduled-tasks/dependencies.d.ts" />
export declare const DateTime: typeof import('luxon').DateTime & {
    fromISO(value: string, options: { zone: string }): DateTime;
};
export declare const IANAZone: { isValidZone(zone: string): boolean };
export type DateTime = import('luxon').DateTime;

import { z } from 'zod';
export declare const failureStatus: z.ZodObject<{
    status: z.ZodNumber;
}, z.core.$strip>;
export declare class KeyedCallRefusal extends Error {
}
export declare const echoesKey: (key: string | undefined, ...answers: (string | Buffer)[]) => boolean;
export declare const keyedCallFailure: (what: string, status: number | undefined) => Error;
export declare const keyedCallRefused: (what: string) => KeyedCallRefusal;

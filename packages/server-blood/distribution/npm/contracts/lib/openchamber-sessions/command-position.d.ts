import { z } from 'zod';
export declare const commandPositionSchema: z.ZodObject<{
    after: z.ZodNullable<z.ZodString>;
    pending: z.ZodArray<z.ZodString>;
}, z.core.$strip>;
export type CommandPosition = z.infer<typeof commandPositionSchema>;
interface PositionClient {
    session: {
        inbox: {
            list: (input: {
                sessionID: string;
            }) => Promise<readonly {
                id: string;
            }[]>;
        };
    };
    message: {
        list: (input: {
            sessionID: string;
            limit: number;
            order: 'desc';
        }) => Promise<{
            data: readonly {
                id: string;
            }[];
        }>;
    };
}
export declare const readCommandPosition: (client: PositionClient, sessionID: string) => Promise<CommandPosition | undefined>;
export {};

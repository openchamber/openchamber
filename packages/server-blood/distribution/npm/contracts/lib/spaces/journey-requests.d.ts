import { z } from 'zod';
export declare const createRequestSchema: z.ZodObject<{
    placeId: z.ZodOptional<z.ZodString>;
    projectDirectory: z.ZodString;
    name: z.ZodString;
    start: z.ZodDefault<z.ZodEnum<{
        clean: "clean";
        uncommitted: "uncommitted";
    }>>;
    network: z.ZodDefault<z.ZodObject<{
        mode: z.ZodEnum<{
            allowlist: "allowlist";
            open: "open";
        }>;
        domains: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>>;
    setupCommands: z.ZodDefault<z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>>;
    grants: z.ZodDefault<z.ZodLazy<z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"model">;
        provider: z.ZodString;
        upstream: z.ZodOptional<z.ZodString>;
        secret: z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"typed">;
            value: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            kind: z.ZodLiteral<"env">;
            name: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            kind: z.ZodLiteral<"stored">;
        }, z.core.$strict>], "kind">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"login">;
        provider: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"custom">;
        provider: z.ZodString;
    }, z.core.$strict>], "kind">>>>;
}, z.core.$strip>;
type CreationRefusal = [string, string];
interface CreationRefusals {
    [field: string]: CreationRefusal | undefined;
    [field: symbol]: CreationRefusal | undefined;
    placeId: CreationRefusal;
    projectDirectory: CreationRefusal;
    name: CreationRefusal;
    start: CreationRefusal;
    network: CreationRefusal;
    setupCommands: CreationRefusal;
    grants: CreationRefusal;
}
export declare const CREATE_REFUSALS: CreationRefusals;
export declare const setupRequestSchema: z.ZodObject<{
    commands: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
}, z.core.$strict>;
export declare const grantRequestSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"model">;
    provider: z.ZodString;
    upstream: z.ZodOptional<z.ZodString>;
    secret: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"typed">;
        value: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"env">;
        name: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"stored">;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"domain">;
    upstream: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"login">;
    provider: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"custom">;
    provider: z.ZodString;
}, z.core.$strict>], "kind">;
export type GrantRequest = z.infer<typeof grantRequestSchema>;
export declare const creationGrantsSchema: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"model">;
    provider: z.ZodString;
    upstream: z.ZodOptional<z.ZodString>;
    secret: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"typed">;
        value: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"env">;
        name: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"stored">;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"login">;
    provider: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"custom">;
    provider: z.ZodString;
}, z.core.$strict>], "kind">>;
export declare const openDomainRequestSchema: z.ZodObject<{
    domain: z.ZodPipe<z.ZodString, z.ZodString>;
}, z.core.$strict>;
export declare const applyRequestSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    as: z.ZodLiteral<"branch">;
    branch: z.ZodString;
    removeAfterwards: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strip>, z.ZodObject<{
    as: z.ZodLiteral<"changes">;
    removeAfterwards: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strip>], "as">;
export {};

import type { SourceControlJson, SourceControlJsonObject } from '@openchamber/sdk';
export declare const bindingInputError: (message: string) => Error & {
    code: string;
    status: number;
};
export declare const requiredString: <Value>(value: Value, name: string, makeError?: typeof bindingInputError) => string;
export declare const isOneOf: <Choice extends string>(choices: readonly Choice[], value: unknown) => value is Choice;
export declare function assertRequiredString(value: unknown, name: string): asserts value is string;
export declare function assertExactStrings<Fields extends object, Key extends keyof Fields & string>(fields: Fields, keys: readonly Key[]): asserts fields is Fields & {
    readonly [Field in Key]: string;
};
export declare const readContextError: (code: string, message: string, status: number) => Error & {
    code: string;
    status: number;
};
export declare const mutationContextError: (message: string) => Error & {
    code: string;
    status: number;
};
export declare function assertMutationContextObject(input: SourceControlJson): asserts input is SourceControlJsonObject;

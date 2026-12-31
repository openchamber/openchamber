export type CallbackAddressValue = string | null | undefined;
export declare const createCallbackAddress: (getActiveHost?: () => CallbackAddressValue) => Readonly<{
    callbackHost: () => string;
    isSameMachineAddress: (value: CallbackAddressValue) => boolean;
}>;

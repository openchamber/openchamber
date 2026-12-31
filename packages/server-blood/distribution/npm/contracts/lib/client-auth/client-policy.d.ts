export declare const isMachineClientKind: (kind: string) => kind is "desktop" | "hub";
export declare const isDeviceClientKind: (kind: string) => kind is "browser" | "desktop" | "mobile";
export declare const refusesClientKindByPolicy: (kind: string) => boolean;
export declare const CLIENT_POLICY_REFUSAL: {
    readonly error: "Your organization's policy doesn't let this device or computer connect to this one.";
    readonly code: 'enterprise_mode';
};

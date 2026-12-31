interface ModelReference {
    model?: unknown;
    providerID?: unknown;
    modelID?: unknown;
}
export declare const EMPTY_SESSION_AUTO_ERROR = "Auto cannot be selected for an empty session; provide a prompt or a specific model";
export declare const splitModel: (value: string | null | undefined) => {
    providerID: string;
    modelID: string;
} | null;
export declare const resolveRequestedModel: (payload: ModelReference) => {
    providerID: string;
    modelID: string;
} | null;
export declare const assertEmptySessionModel: (payload: ModelReference, model: ReturnType<typeof resolveRequestedModel>) => void;
export {};

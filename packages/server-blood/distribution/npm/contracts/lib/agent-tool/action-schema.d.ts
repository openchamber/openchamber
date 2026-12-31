export declare const CONTROL_TOOL_DESCRIPTION: string;
export interface ActionDefinition {
    action: string;
    description: string;
}
export declare function multiActionSchema(definitions: readonly [ActionDefinition & { action: 'session.create' }, ...ActionDefinition[]]): {
    property: { type: string; description: string; enum?: never };
    required: string[];
    normalize: string;
};
export declare function multiActionSchema(definitions: readonly ActionDefinition[]): {
    property: {
        type: string;
        enum: string[];
        description: string;
    };
    required: string[];
    normalize: string;
};
export declare const singleActionSchema: (definition: ActionDefinition) => {
    property: {
        type: string;
        description: string;
    };
    required: never[];
    normalize: string;
};

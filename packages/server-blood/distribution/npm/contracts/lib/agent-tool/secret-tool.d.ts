export declare const SECRET_PARAMETER_PROPERTIES: {
    program: {
        type: string;
        description: string;
    };
    args: {
        type: string;
        items: {
            type: string;
        };
        description: string;
    };
    inputs: {
        type: string;
        minItems: number;
        maxItems: number;
        description: string;
        items: {
            type: string;
            properties: {
                env: {
                    type: string;
                    description: string;
                };
                label: {
                    type: string;
                    description: string;
                };
                placeholder: {
                    type: string;
                    description: string;
                };
            };
            required: string[];
            additionalProperties: boolean;
        };
    };
    timeoutMs: {
        type: string;
        minimum: number;
        maximum: number;
        description: string;
    };
    saved: {
        type: string;
        description: string;
    };
    label: {
        type: string;
        description: string;
    };
    reason: {
        type: string;
        description: string;
    };
    placeholder: {
        type: string;
        description: string;
    };
};
export declare const SECRET_TOOL_DESCRIPTION: string;

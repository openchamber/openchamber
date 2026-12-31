import type { ControlInput } from '../openchamber-control/contracts.js';
export declare const SHARE_MAX_RECIPIENTS = 10;
export declare const SHARE_MAX_LABEL_LENGTH = 60;
export declare const SHARE_MAX_SUMMARY_LENGTH = 200;
export declare const SHARE_MIN_HOURS = 1;
export declare const SHARE_MAX_MESSAGE_LENGTH = 20000;
export type ShareRecipientInput = {
    label: string;
    email: string | null;
};
export type SharePlanStep = {
    id: string;
    title: string;
    detail: string | null;
};
export declare const parseShareRequest: (raw: ControlInput['share']) => {
    recipients: ShareRecipientInput[];
    summary: string | null;
    expectAnswer: boolean;
    expiresInHours: number | undefined;
    message: string | null;
    plan: SharePlanStep[] | null;
};
export type ShareRequest = ReturnType<typeof parseShareRequest>;
export declare const SHARE_TOOL_PARAMETER: {
    type: string;
    description: string;
    properties: {
        recipients: {
            type: string;
            minItems: number;
            maxItems: number;
            items: {
                type: string;
                maxLength: number;
            };
            description: string;
        };
        summary: {
            type: string;
            maxLength: number;
            description: string;
        };
        expectAnswer: {
            type: string;
            description: string;
        };
        expiresInHours: {
            type: string;
            minimum: number;
            description: string;
        };
        message: {
            type: string;
            maxLength: number;
            description: string;
        };
        plan: {
            type: string;
            description: string;
            properties: {
                steps: {
                    type: string;
                    minItems: number;
                    maxItems: number;
                    items: {
                        type: string;
                        properties: {
                            id: {
                                type: string;
                                description: string;
                            };
                            title: {
                                type: string;
                                maxLength: number;
                            };
                            detail: {
                                type: string;
                                maxLength: number;
                                description: string;
                            };
                        };
                        required: string[];
                        additionalProperties: boolean;
                    };
                };
            };
            required: string[];
            additionalProperties: boolean;
        };
    };
    required: string[];
    additionalProperties: boolean;
};

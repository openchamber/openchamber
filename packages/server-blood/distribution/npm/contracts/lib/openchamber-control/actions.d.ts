export declare const OPENCHAMBER_CONTROL_ACTION_DEFINITIONS: readonly ({
    action: string;
    title: string;
    description: string;
} | {
    action: string;
    title: string;
    description: string;
    agentExposed: boolean;
})[];
export declare const OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS: readonly ({
    action: string;
    title: string;
    description: string;
} | {
    action: string;
    title: string;
    description: string;
    agentExposed: boolean;
})[];
export declare const OPENCHAMBER_AGENT_TOOL_ACTIONS: readonly string[];
export declare const OPENCHAMBER_SCHEDULE_ACTION_DEFINITIONS: readonly ({
    action: string;
    title: string;
    description: string;
} | {
    action: string;
    title: string;
    description: string;
    agentExposed: boolean;
})[];
export declare const OPENCHAMBER_SCHEDULE_ACTIONS: readonly string[];
export declare const OPENCHAMBER_WEB_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_WEB_ACTIONS: readonly string[];
export declare const OPENCHAMBER_MEMORY_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_MEMORY_ACTIONS: readonly string[];
export declare const OPENCHAMBER_KNOWLEDGE_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_KNOWLEDGE_ACTIONS: readonly string[];
export declare const OPENCHAMBER_NOTIFY_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_NOTIFY_ACTIONS: readonly string[];
export declare const OPENCHAMBER_RENDER_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_RENDER_ACTIONS: readonly string[];
export declare const OPENCHAMBER_IMAGE_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_IMAGE_ACTIONS: readonly string[];
export declare const OPENCHAMBER_SECRET_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_SECRET_ACTIONS: readonly string[];
export declare const OPENCHAMBER_USAGE_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_USAGE_ACTIONS: readonly string[];
export declare const OPENCHAMBER_TERMINAL_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_TERMINAL_ACTIONS: readonly string[];
export declare const OPENCHAMBER_PROJECT_ACTIONS_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_PROJECT_ACTIONS_ACTIONS: readonly string[];
export declare const OPENCHAMBER_WORKFLOW_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_WORKFLOW_ACTIONS: readonly string[];
export declare const WORKFLOW_ANSWER_TOOL = "openchamber_workflow_answer";
export declare const CONTROL_ONLY_PARAMETER_PROPERTIES: Readonly<{
    watchId: {
        type: string;
        description: string;
    };
    mode: {
        type: string;
        enum: string[];
        description: string;
    };
    childIds: {
        type: string;
        items: {
            type: string;
        };
        description: string;
    };
    minutes: {
        type: string;
        minimum: number;
        maximum: number;
        description: string;
    };
    cursor: {
        type: string;
        description: string;
    };
    providerId: {
        type: string;
        description: string;
    };
    window: {
        type: string;
        description: string;
    };
    remainingPercent: {
        type: string;
        minimum: number;
        maximum: number;
    };
    reset: {
        type: string;
        description: string;
    };
    item: {
        type: string;
        description: string;
    };
    judged: {
        type: string;
        items: {
            type: string;
        };
        description: string;
    };
    topic: {
        type: string;
        description: string;
    };
    decision: {
        type: string;
        description: string;
    };
    reason: {
        type: string;
        description: string;
    };
    supersedes: {
        type: string;
        description: string;
    };
    before: {
        type: string;
        minimum: number;
        description: string;
    };
    squadId: {
        type: string;
        description: string;
    };
    squad: {
        type: string;
        description: string;
        additionalProperties: boolean;
    };
    url: {
        type: string;
        description: string;
    };
    identifier: {
        type: string;
        description: string;
    };
    source: {
        type: string;
        description: string;
    };
    args: {
        type: string;
        description: string;
    };
    waitId: {
        type: string;
        description: string;
    };
    questions: {
        type: string;
        items: {
            type: string;
            properties: {
                id: {
                    type: string;
                };
                title: {
                    type: string;
                    description: string;
                };
                about: {
                    type: string;
                    description: string;
                };
                question: {
                    type: string;
                    description: string;
                };
                options: {
                    type: string;
                    items: {
                        type: string;
                        properties: {
                            label: {
                                type: string;
                                description: string;
                            };
                            effect: {
                                type: string;
                                description: string;
                            };
                        };
                        required: string[];
                    };
                    description: string;
                };
                recommended: {
                    type: string;
                    description: string;
                };
                sessionId: {
                    type: string;
                    description: string;
                };
                close: {
                    type: string;
                };
            };
            required: string[];
        };
        description: string;
    };
    suggestions: {
        type: string;
        items: {
            type: string;
        };
        description: string;
    };
    mine: {
        type: string;
        description: string;
    };
    peers: {
        type: string;
        description: string;
    };
    leads: {
        type: string;
        description: string;
    };
    folder: {
        type: string[];
        description: string;
    };
    parentId: {
        type: string[];
        description: string;
    };
    name: {
        type: string;
        description: string;
    };
}>;
export declare const OPENCHAMBER_WORKFLOW_ANSWER_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_WORKFLOW_ANSWER_ACTIONS: readonly string[];
export declare const REPORT_TOOL = "openchamber_report";
export declare const OPENCHAMBER_REPORT_ACTION_DEFINITIONS: readonly {
    action: string;
    title: string;
    description: string;
}[];
export declare const OPENCHAMBER_REPORT_ACTIONS: readonly string[];
export declare const ACTIONS_BY_TOOL: Readonly<Record<string, readonly string[]>>;
export declare const AGENT_TOOL_ACTION_TITLES: Readonly<Record<string, string>>;
export declare const bareActionAliases: (actions: readonly string[]) => {
    [k: string]: string;
};
export declare const resolveAgentToolAction: (requested: string | null, toolName: string | null) => {
    action: string;
    error?: undefined;
} | {
    action?: undefined;
    error: string;
};
export declare const OPENCHAMBER_USER_ACTIONS: readonly string[];
export declare const OPENCHAMBER_ALL_ACTIONS: readonly string[];

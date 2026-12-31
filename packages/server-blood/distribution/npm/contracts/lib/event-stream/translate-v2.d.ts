import type { JsonObject, JsonValue } from './contracts.js';
export declare const wireEventDirectory: (payload: JsonValue) => string;
export declare function translateWireEvent(payload: JsonValue): {
    type: "form.created";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        form: JsonObject;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "form.settled";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        formID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "installation.update-available";
    id: string;
    created: number;
    properties: Partial<{
        version: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "mcp.status.changed";
    id: string;
    created: number;
    properties: Partial<{
        server: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "message.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            sessionID: string;
            role: string;
            text: string;
            parts: {
                type: string;
                text: string;
            }[];
            metadata: JsonValue | undefined;
            time: {
                created: number;
            };
        }>;
        parts: {
            type: string;
            text: string;
        }[];
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "message.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            sessionID: string;
            role: string;
            finish: string | undefined;
            cost: JsonValue | undefined;
            tokens: JsonValue | undefined;
            time: {
                completed: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "permission.asked";
    id: string;
    created: number;
    properties: Partial<Partial<{
        id: string;
        sessionID: string;
        action: string;
        resources: JsonValue[];
        save: JsonValue[] | undefined;
        metadata: JsonValue | undefined;
        source: JsonValue | undefined;
        message: string | undefined;
    }> & {
        directory: string | undefined;
    }>;
}[] | {
    type: "permission.replied";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        requestID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "server.connected";
    id: string;
    created: number;
    properties: Partial<{
        directory: string | undefined;
    }>;
}[] | {
    type: "session.archived";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.compacted";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.created";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            parentID: string | undefined;
            projectID: string | undefined;
            directory: string | undefined;
            title: string | undefined;
            agent: string | undefined;
            model: JsonValue | undefined;
            metadata: JsonValue | undefined;
            permissions: JsonValue | undefined;
            time: {
                created: number;
                updated: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.deleted";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: {
            id: string;
        };
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.forked";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        parentID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.metadata.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        metadata: JsonObject;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.shell.started";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.unarchived";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            title: string | undefined;
            directory: string | undefined;
            time: {
                updated: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            directory: string | undefined;
            projectID: string | undefined;
            time: {
                updated: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "session.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            directory: string | undefined;
            cost: JsonValue | undefined;
            tokens: JsonValue | undefined;
            time: {
                updated: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
}[] | {
    type: "vcs.branch.updated";
    id: string;
    created: number;
    properties: Partial<{
        branch: string | undefined;
    } & {
        directory: string | undefined;
    }>;
}[] | ({
    type: "message.updated";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
        info: Partial<{
            id: string;
            sessionID: string;
            role: string;
            agent: string | undefined;
            providerID: string | undefined;
            modelID: string | undefined;
            time: {
                created: number;
            };
        }>;
    } & {
        directory: string | undefined;
    }>;
} | {
    type: "session.status";
    id: string;
    created: number;
    properties: Partial<{
        turnStartedAt?: number;
        sessionID: string;
        status: JsonObject;
    } & {
        directory: string | undefined;
    }>;
})[] | ({
    type: "session.error";
    id: string;
    created: number;
    properties: Partial<Partial<{
        sessionID: string;
        error: Partial<{
            name: string;
            type: string;
            message: string;
            status: JsonValue | undefined;
        }>;
        turnMessage: JsonValue | undefined;
    }> & {
        directory: string | undefined;
    }>;
} | {
    type: "session.status";
    id: string;
    created: number;
    properties: Partial<{
        turnStartedAt?: number;
        sessionID: string;
        status: JsonObject;
    } & {
        directory: string | undefined;
    }>;
})[] | ({
    type: "session.idle";
    id: string;
    created: number;
    properties: Partial<{
        sessionID: string;
    } & {
        directory: string | undefined;
    }>;
} | {
    type: "session.status";
    id: string;
    created: number;
    properties: Partial<{
        turnStartedAt?: number;
        sessionID: string;
        status: JsonObject;
    } & {
        directory: string | undefined;
    }>;
})[];
export type TranslatedEvent = ReturnType<typeof translateWireEvent>[number];
export declare function forwardTranslatedWireEvent(payload: JsonValue, handle: ((event: TranslatedEvent) => void) | null | undefined): void;

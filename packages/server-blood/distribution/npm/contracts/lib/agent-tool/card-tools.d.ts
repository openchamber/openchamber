export declare const cardTool: (name: string, codeMode: boolean) => {
    mode: string;
    guard: string;
    result: string;
};
declare const catalog: {
    openchamber_render: string;
    openchamber_secret: string;
    openchamber_image: string;
    openchamber_workflow: string;
    openchamber: string;
    openchamber_schedule: string;
    openchamber_web: string;
    openchamber_memory: string;
    openchamber_knowledge: string;
    openchamber_notify: string;
    openchamber_usage: string;
    openchamber_terminal: string;
    openchamber_actions: string;
};
export declare function toolNamespaces(enabled?: Record<keyof typeof catalog, boolean>): string[];
export {};

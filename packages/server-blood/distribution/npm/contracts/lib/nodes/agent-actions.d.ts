export declare const NODE_AGENT_TOOLS_CAPABILITY = "node.agent-tools.v1";
export declare const NODE_SCHEDULE_APPROVAL_CAPABILITY = "node.schedule-approval.v1";
export declare const NODE_AGENT_ROUTE = "/api/openchamber/node/agent-action";
export declare const AGENTS_OFF: {
    readonly error: "This machine's owner turned off agent tools and workflows from your computer. Do the work somewhere else, or ask the user.";
    readonly code: 'refused_by_policy';
};
export declare const SCHEDULER_ACTIONS: Set<string>;
export declare const TARGETED_AGENT_ACTIONS: Set<string>;
export declare const HOLDER_AGENT_ACTIONS: Set<string>;

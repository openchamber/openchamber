export interface CreatedSessionGoal {
    id: string;
    objective: string;
    objectiveFile: boolean;
    status: 'active';
    tokenBudget: number | null;
    tokensUsed: number;
    turnsUsed: number;
    blockedStreak: number;
    note: string;
    statusReason: string;
    lastAccountedMessageID: string;
    createdAt: number;
    updatedAt: number;
}
export interface CreateSessionGoalInput {
    sessionID: string;
    directory: string;
    objective: unknown;
    tokenBudget?: number | null | undefined;
    providerID?: unknown;
    modelID?: unknown;
    onWarning?: (message: string, cause: unknown) => void;
    persistSessionGoal?: ((sessionID: string, directory: string, goal: CreatedSessionGoal) => void) | null;
}
export declare const buildGoalIntroText: (tokenBudget: number | null | undefined) => string;
export declare const createSessionGoal: ({ sessionID, directory, objective, tokenBudget, providerID, modelID, onWarning, persistSessionGoal, }: CreateSessionGoalInput) => Promise<CreatedSessionGoal>;

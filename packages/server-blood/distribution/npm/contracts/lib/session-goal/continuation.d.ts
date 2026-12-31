interface ContinuedGoal {
    objective: string;
    tokenBudget: number | null;
    tokensUsed: number;
}
export declare const buildContinuationPrompt: (goal: ContinuedGoal) => string;
export {};

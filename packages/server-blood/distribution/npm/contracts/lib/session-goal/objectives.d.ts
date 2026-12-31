export type ObjectiveContent = string | number | boolean | null | ObjectiveContent[] | {
    [key: string]: ObjectiveContent;
};
export declare const GOAL_OBJECTIVE_CHAR_LIMIT = 5000;
export declare const writeObjective: (sessionId: string, content: ObjectiveContent | undefined) => Promise<{
    content: string;
}>;
export declare const readObjective: (sessionId: string) => Promise<string | null>;
export declare const deleteObjective: (sessionId: string) => Promise<void>;

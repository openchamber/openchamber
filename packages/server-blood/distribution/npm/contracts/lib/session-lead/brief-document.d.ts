export declare const briefDirection: (file: string) => string;
type BriefFill = {
    length: number;
    limit: number;
    excess: number;
    warning?: string;
};
export declare const briefFill: (file: string) => BriefFill;
export {};

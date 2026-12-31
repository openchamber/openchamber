export declare const createLeadBriefStore: ({ dataDir }: {
    dataDir: string;
}) => {
    pathOf: (id: string) => string;
    teamPathOf: (id: string) => string;
    readTeamRules: (id: string) => Promise<string | null>;
    readRaw: (id: string) => Promise<string | null>;
    read: (id: string) => Promise<string | null>;
    remove: (id: string) => Promise<void>;
    observe: (changed: (id: string, team: boolean) => Promise<void>) => {
        start: () => Promise<void>;
        stop: () => void;
    };
};
export type LeadBriefStore = ReturnType<typeof createLeadBriefStore>;

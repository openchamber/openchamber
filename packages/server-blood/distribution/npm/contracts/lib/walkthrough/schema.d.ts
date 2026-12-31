export type ModelJson = null | boolean | number | string | ModelJson[] | ModelJsonObject;
export interface ModelJsonObject {
    [key: string]: ModelJson | undefined;
}
export type WalkthroughStop = {
    id: string;
    title: string;
    hunkIds: string[];
    importance: (typeof STOP_IMPORTANCE)[number];
    prose: string;
    observations: {
        kind: (typeof OBSERVATION_KINDS)[number];
        note: string;
    }[];
};
export type WalkthroughChapter = {
    id: string;
    title: string;
    icon: (typeof CHAPTER_ICONS)[number];
    blurb: string;
    stops: WalkthroughStop[];
};
export type Walkthrough = {
    story?: string;
    references?: Record<string, string>;
    diagram?: {
        from: string;
        to: string;
        when: string;
    }[];
    title: string;
    focus: string;
    chapters: WalkthroughChapter[];
    routine: {
        path: string;
        note: string;
    }[];
};
interface RoutineDigestFile {
    path: string;
    hunks: {
        alias: string;
    }[];
}
export declare const WALKTHROUGH_VERSION = 1;
export declare const PROMPT_VERSION = 10;
export declare const MAX_CHAPTERS = 6;
export declare const MAX_STOPS = 16;
export declare const MAX_HUNKS_PER_STOP = 14;
export declare const MAX_CHAPTER_TITLE_CHARS = 24;
export declare const MAX_OBSERVATIONS = 6;
declare const CHAPTER_ICONS: ['bug', 'wrench', 'path', 'flask', 'doc', 'gear'];
declare const STOP_IMPORTANCE: ['critical', 'normal', 'context'];
export declare const OBSERVATION_KINDS: ['decision', 'cost', 'limitation', 'asymmetry', 'unproven'];
export declare const responseSchema: {
    type: string;
    properties: {
        title: {
            type: string;
        };
        story: {
            type: string;
        };
        diagram: {
            type: string;
            items: {
                type: string;
                properties: {
                    from: {
                        type: string;
                    };
                    to: {
                        type: string;
                    };
                    when: {
                        type: string;
                    };
                };
                required: string[];
                additionalProperties: boolean;
            };
        };
        focus: {
            type: string;
        };
        chapters: {
            type: string;
            items: {
                type: string;
                properties: {
                    title: {
                        type: string;
                    };
                    icon: {
                        type: string;
                        enum: ["bug", "wrench", "path", "flask", "doc", "gear"];
                    };
                    blurb: {
                        type: string;
                    };
                    stops: {
                        type: string;
                        items: {
                            type: string;
                            properties: {
                                title: {
                                    type: string;
                                };
                                hunks: {
                                    type: string;
                                    items: {
                                        type: string;
                                    };
                                };
                                importance: {
                                    type: string;
                                    enum: ["critical", "normal", "context"];
                                };
                                prose: {
                                    type: string;
                                };
                                observations: {
                                    type: string;
                                    items: {
                                        type: string;
                                        properties: {
                                            kind: {
                                                type: string;
                                                enum: ["decision", "cost", "limitation", "asymmetry", "unproven"];
                                            };
                                            note: {
                                                type: string;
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
                };
                required: string[];
                additionalProperties: boolean;
            };
        };
        routine: {
            type: string;
            items: {
                type: string;
                properties: {
                    path: {
                        type: string;
                    };
                    note: {
                        type: string;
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
export declare function normalizeWalkthrough(raw: ModelJson, idByAlias: Map<string, string>, digestFiles?: RoutineDigestFile[]): Walkthrough;
export declare function parseModelJson(text: string): ModelJson;
export {};

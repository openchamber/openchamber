import { parseEffectiveConfig } from './store.js';
import type { LegacyAuthFile } from '../opencode/auth.js';
import type { JsonValue } from '../shared/json-values.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { AutoSelectionInput, CustomEndpointInput, HookPermissionEvent, HookPermissionVerdict, PublicCustomEndpoint, RoutingAttempt, RoutingBody, RoutingModelRef, RoutingRuntimeOptions, SessionScope } from './contracts.js';
export declare const requestTextOf: (body: RoutingBody) => string;
export declare const attachmentHint: (body: RoutingBody) => string;
export declare const routingRequestTextOf: (body: RoutingBody) => string;
export declare const readOpenCodeKeys: ({ readAuth, env }?: {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    env?: NodeJS.ProcessEnv;
}) => Promise<{
    zenKey: string | null;
    openrouterKey: string | null;
    vercelKey: string | null;
    geminiKey: string | null;
}>;
export declare function createRoutingRuntime({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastGlobalUiEvent, fetchImpl, store, jev, readProviderKeys, zenPromotionActive, enterpriseMode, readPinnedEndpoint, listCatalogModels, readSessionHistory, readConfigEntries, readSessionAgent, isSessionWarm, readToolCall, afterAgentSwitch, now, }: RoutingRuntimeOptions): {
    describe: () => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    classifierEndpoint: () => Promise<import("./classifier.js").ClassifierEndpoint | null>;
    noteModelSelection: (sessionId: string, model: JsonValue | undefined, directory?: string | null) => boolean;
    isAutoSession: (sessionId: string) => boolean;
    resolveAutoSelection: ({ sessionId, directory, model, agent, requestText, checkAgent }: AutoSelectionInput) => Promise<{
        model: RoutingModelRef;
        agent: string | null;
        decision: RoutingAttempt & {
            providerID: string;
            modelID: string;
            variant: string | null;
            agent: string | null;
        };
    } | null>;
    applySessionSelection: (sessionId: string, directory: SessionScope['directory'], selection: {
        model: RoutingModelRef;
        agent: string | null;
    }) => Promise<void>;
    routeSend: ({ sessionId, directory, body }: SessionScope & {
        body: RoutingBody;
    }) => Promise<(RoutingAttempt & {
        providerID: string;
        modelID: string;
        variant: string | null;
        agent: string | null;
    }) | null>;
    evaluateHookPermission: (event: HookPermissionEvent) => Promise<HookPermissionVerdict>;
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>, authorize: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => void;
    legacySafetyNetEnabled: () => Promise<boolean>;
    updateConfig: (input: Parameters<typeof parseEffectiveConfig>[0]) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    setToken: (token: JsonValue | undefined) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    clearToken: () => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    setGeminiKey: (key: JsonValue | undefined) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    setGeminiModel: (model: JsonValue | undefined) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    clearGeminiKey: () => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    setClassifierSource: (source: JsonValue | undefined) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    setCustomEndpoint: (input: CustomEndpointInput) => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    clearCustomEndpoint: () => Promise<{
        available: boolean;
        autoReady: boolean;
        jevAvailable: boolean;
        tokenPresent: boolean;
        geminiKeyPresent: boolean;
        geminiModel: "gemini-decision-1" | "gemini-decision-2";
        customEndpoint: PublicCustomEndpoint | null;
        enterpriseMode: boolean;
        jevSource: string;
        classifier: {
            selected: import("./classifier.js").ClassifierSource;
            effective: Exclude<import("./classifier.js").ClassifierSource, 'off'> | null;
            sources: {
                id: import("./classifier.js").ClassifierSource;
                usable: boolean;
            }[];
        } | null;
        classification: import("./classifier.js").Classifier;
        config: {
            enabled: boolean;
            fallback: {
                model: {
                    providerID: string;
                    modelID: string;
                };
                variant: string | null;
            } | null;
            minConfidence: number;
            preserveCache: boolean;
            safetyNet: {
                enabled: boolean;
                threshold: number;
            };
            categories: {
                id: string;
                builtin: boolean;
                enabled: boolean;
                name: string;
                description: string;
                model: {
                    providerID: string;
                    modelID: string;
                } | null;
                variant: string | null;
                agent: string | null;
            }[];
        };
        builtins: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    testClassifier: (draft?: CustomEndpointInput, savedCustom?: boolean) => Promise<{
        ok: boolean;
        reason: string;
        ms?: undefined;
        status?: undefined;
        message?: undefined;
        source?: undefined;
        model?: undefined;
    } | {
        ok: boolean;
        reason: string;
        source: string;
        model: string;
        ms?: undefined;
        status?: undefined;
        message?: undefined;
    } | {
        ok: boolean;
        source: string;
        model: string;
        ms: number;
        status?: undefined;
        reason?: undefined;
        message?: undefined;
    } | {
        ms?: undefined;
        ok: boolean;
        reason: string;
        status: number;
        source: string;
        model: string;
        message?: undefined;
    } | {
        ms?: undefined;
        status?: undefined;
        ok: boolean;
        reason: string;
        message: string;
        source: string;
        model: string;
    }>;
};

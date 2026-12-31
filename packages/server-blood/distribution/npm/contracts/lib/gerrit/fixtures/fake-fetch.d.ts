import fixtures from './api.json' with { type: 'json' };
export type GerritFixtureJson = string | number | boolean | null | GerritFixtureJson[] | {
    [key: string]: GerritFixtureJson | undefined;
};
export interface GerritFixtureRequestInit {
    method?: string;
    headers?: HeadersInit;
    redirect?: RequestRedirect;
    body?: string | undefined;
    signal?: AbortSignal;
}
export interface GerritFixtureCall {
    method: string;
    url: URL;
    headers: HeadersInit;
    redirect: RequestRedirect | undefined;
    authenticated: boolean;
    body: GerritFixtureJson | undefined;
}
export type GerritFixtureAnswer = GerritFixtureJson | Response | undefined;
export type GerritFixtureRoute = GerritFixtureAnswer | ((call: GerritFixtureCall) => GerritFixtureAnswer | Promise<GerritFixtureAnswer>);
export type GerritFixtureRoutes = Record<string, GerritFixtureRoute>;
export interface GerritFixtureReplay {
    status: number;
    body: string;
    contentType?: string;
}
export declare const ORIGIN = "https://gerrit.example.com";
export { fixtures };
export declare const PS3: string;
export declare const PS2: string;
export declare const CHANGE = "/changes/platform%2Fapp~42";
export declare const gerritBase64: (value: string) => Response;
export declare const replay: ({ status, body, contentType }: GerritFixtureReplay) => Response;
export declare function fakeGerrit(routes?: GerritFixtureRoutes): {
    fetch: (input: string | URL, init?: GerritFixtureRequestInit) => Promise<Response>;
    calls: GerritFixtureCall[];
};
export declare const resolvePlatformApp: () => Promise<{
    repos: {
        owner: string;
        name: string;
        project: string;
        repoPath: string;
        url: string;
        remoteName: string;
    }[];
}>;
export declare function changeRoutes(extra?: GerritFixtureRoutes): {
    [x: string]: {
        _account_id: number;
        name: string;
        email: string;
        username: string;
    } | {
        id: string;
        triplet_id: string;
        project: string;
        branch: string;
        topic: string;
        attention_set: {
            "1000096": {
                account: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                last_update: string;
                reason: string;
            };
        };
        removed_from_attention_set: {};
        hashtags: string[];
        change_id: string;
        subject: string;
        status: string;
        created: string;
        updated: string;
        submit_type: string;
        submittable: boolean;
        insertions: number;
        deletions: number;
        total_comment_count: number;
        unresolved_comment_count: number;
        has_review_started: boolean;
        meta_rev_id: string;
        _number: number;
        virtual_id_number: number;
        owner: {
            _account_id: number;
            name: string;
            email: string;
            username: string;
        };
        labels: {
            "Code-Review": {
                recommended: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                all: ({
                    value: number;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                    date?: undefined;
                } | {
                    value: number;
                    date: string;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                })[];
                values: {
                    "-2": string;
                    "-1": string;
                    " 0": string;
                    "+1": string;
                    "+2": string;
                };
                description: string;
                value: number;
                default_value: number;
            };
            Verified: {
                approved: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                all: ({
                    value: number;
                    date: string;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                } | {
                    date?: undefined;
                    value: number;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                })[];
                values: {
                    "-1": string;
                    " 0": string;
                    "+1": string;
                };
                description: string;
                default_value: number;
                optional: boolean;
            };
        };
        permitted_labels: {
            "Code-Review": string[];
            Verified: string[];
        };
        removable_labels: {
            Verified: {
                "+1": {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                }[];
            };
            "Code-Review": {
                "+1": {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                }[];
            };
        };
        removable_reviewers: {
            _account_id: number;
            name: string;
            email: string;
            username: string;
        }[];
        reviewers: {
            REVIEWER: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            }[];
        };
        pending_reviewers: {};
        messages: ({
            id: string;
            tag: string;
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            date: string;
            message: string;
            accounts_in_message: never[];
            _revision_number: number;
        } | {
            tag?: undefined;
            id: string;
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            date: string;
            message: string;
            accounts_in_message: never[];
            _revision_number: number;
        })[];
        current_revision_number: number;
        current_revision: string;
        revisions: {
            "459142aa76766de544e329264fb6b4d510d461d1": {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                branch: string;
            };
            d8e27c021ec2e83a9af6968f850b652d79cdf0d9: {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                branch: string;
            };
            "4a01eedbd43e1f34e44eb9c8e45c49c29c9d1fb1": {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                commit: {
                    parents: {
                        commit: string;
                        subject: string;
                    }[];
                    author: {
                        name: string;
                        email: string;
                        date: string;
                        tz: number;
                    };
                    committer: {
                        name: string;
                        email: string;
                        date: string;
                        tz: number;
                    };
                    subject: string;
                    message: string;
                };
                branch: string;
            };
        };
        requirements: never[];
        submit_records: {
            rule_name: string;
            status: string;
            labels: ({
                label: string;
                status: string;
                applied_by?: undefined;
            } | {
                label: string;
                status: string;
                applied_by: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
            })[];
        }[];
        submit_requirements: {
            name: string;
            status: string;
            is_legacy: boolean;
            submittability_expression_result: {
                expression: string;
                fulfilled: boolean;
                status: string;
                passing_atoms: never[];
                failing_atoms: string[];
            };
        }[];
    } | {
        "src/old.js": {
            status: string;
            old_mode: number;
            lines_deleted: number;
            size_delta: number;
            size: number;
        };
        "/COMMIT_MSG": {
            status: string;
            lines_inserted: number;
            size_delta: number;
            size: number;
        };
        "docs/login.md": {
            status: string;
            new_mode: number;
            lines_inserted: number;
            size_delta: number;
            size: number;
        };
        "src/login.js": {
            old_mode: number;
            new_mode: number;
            lines_inserted: number;
            lines_deleted: number;
            size_delta: number;
            size: number;
        };
        "src/session.js": {
            status: string;
            old_mode: number;
            new_mode: number;
            old_path: string;
            size_delta: number;
            size: number;
        };
    } | {
        "src/login.js": {
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            change_message_id: string;
            unresolved: boolean;
            patch_set: number;
            id: string;
            line: number;
            updated: string;
            message: string;
            commit_id: string;
        }[];
    } | {
        changes: {
            project: string;
            change_id: string;
            commit: {
                commit: string;
                parents: {
                    commit: string;
                }[];
                author: {
                    name: string;
                    email: string;
                    date: string;
                    tz: number;
                };
                subject: string;
            };
            _change_number: number;
            _revision_number: number;
            _current_revision_number: number;
            status: string;
        }[];
    } | (() => Response) | GerritFixtureRoute;
    'GET /accounts/self': {
        _account_id: number;
        name: string;
        email: string;
        username: string;
    };
    'GET /config/server/version': string;
    'GET /projects/platform%2Fapp/HEAD': string;
    "GET /changes/platform%2Fapp~42": {
        id: string;
        triplet_id: string;
        project: string;
        branch: string;
        topic: string;
        attention_set: {
            "1000096": {
                account: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                last_update: string;
                reason: string;
            };
        };
        removed_from_attention_set: {};
        hashtags: string[];
        change_id: string;
        subject: string;
        status: string;
        created: string;
        updated: string;
        submit_type: string;
        submittable: boolean;
        insertions: number;
        deletions: number;
        total_comment_count: number;
        unresolved_comment_count: number;
        has_review_started: boolean;
        meta_rev_id: string;
        _number: number;
        virtual_id_number: number;
        owner: {
            _account_id: number;
            name: string;
            email: string;
            username: string;
        };
        labels: {
            "Code-Review": {
                recommended: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                all: ({
                    value: number;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                    date?: undefined;
                } | {
                    value: number;
                    date: string;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                })[];
                values: {
                    "-2": string;
                    "-1": string;
                    " 0": string;
                    "+1": string;
                    "+2": string;
                };
                description: string;
                value: number;
                default_value: number;
            };
            Verified: {
                approved: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                all: ({
                    value: number;
                    date: string;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                } | {
                    date?: undefined;
                    value: number;
                    permitted_voting_range: {
                        min: number;
                        max: number;
                    };
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                })[];
                values: {
                    "-1": string;
                    " 0": string;
                    "+1": string;
                };
                description: string;
                default_value: number;
                optional: boolean;
            };
        };
        permitted_labels: {
            "Code-Review": string[];
            Verified: string[];
        };
        removable_labels: {
            Verified: {
                "+1": {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                }[];
            };
            "Code-Review": {
                "+1": {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                }[];
            };
        };
        removable_reviewers: {
            _account_id: number;
            name: string;
            email: string;
            username: string;
        }[];
        reviewers: {
            REVIEWER: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            }[];
        };
        pending_reviewers: {};
        messages: ({
            id: string;
            tag: string;
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            date: string;
            message: string;
            accounts_in_message: never[];
            _revision_number: number;
        } | {
            tag?: undefined;
            id: string;
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            date: string;
            message: string;
            accounts_in_message: never[];
            _revision_number: number;
        })[];
        current_revision_number: number;
        current_revision: string;
        revisions: {
            "459142aa76766de544e329264fb6b4d510d461d1": {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                branch: string;
            };
            d8e27c021ec2e83a9af6968f850b652d79cdf0d9: {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                branch: string;
            };
            "4a01eedbd43e1f34e44eb9c8e45c49c29c9d1fb1": {
                kind: string;
                _number: number;
                created: string;
                uploader: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
                ref: string;
                fetch: {
                    "anonymous http": {
                        url: string;
                        ref: string;
                    };
                    http: {
                        url: string;
                        ref: string;
                    };
                };
                commit: {
                    parents: {
                        commit: string;
                        subject: string;
                    }[];
                    author: {
                        name: string;
                        email: string;
                        date: string;
                        tz: number;
                    };
                    committer: {
                        name: string;
                        email: string;
                        date: string;
                        tz: number;
                    };
                    subject: string;
                    message: string;
                };
                branch: string;
            };
        };
        requirements: never[];
        submit_records: {
            rule_name: string;
            status: string;
            labels: ({
                label: string;
                status: string;
                applied_by?: undefined;
            } | {
                label: string;
                status: string;
                applied_by: {
                    _account_id: number;
                    name: string;
                    email: string;
                    username: string;
                };
            })[];
        }[];
        submit_requirements: {
            name: string;
            status: string;
            is_legacy: boolean;
            submittability_expression_result: {
                expression: string;
                fulfilled: boolean;
                status: string;
                passing_atoms: never[];
                failing_atoms: string[];
            };
        }[];
    };
    "GET /changes/platform%2Fapp~42/comments": {
        "src/login.js": {
            author: {
                _account_id: number;
                name: string;
                email: string;
                username: string;
            };
            change_message_id: string;
            unresolved: boolean;
            patch_set: number;
            id: string;
            line: number;
            updated: string;
            message: string;
            commit_id: string;
        }[];
    };
    "GET /changes/platform%2Fapp~42/revisions/current/related": {
        changes: {
            project: string;
            change_id: string;
            commit: {
                commit: string;
                parents: {
                    commit: string;
                }[];
                author: {
                    name: string;
                    email: string;
                    date: string;
                    tz: number;
                };
                subject: string;
            };
            _change_number: number;
            _revision_number: number;
            _current_revision_number: number;
            status: string;
        }[];
    };
};

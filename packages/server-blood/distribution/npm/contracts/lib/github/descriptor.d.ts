declare function normalizeGitHubInstance(raw: string | undefined): string;
export declare const githubDescriptor: Readonly<{
    id: "github";
    label: "GitHub";
    terminology: Readonly<{
        changeRequest: "pullRequest";
        ci: "checks";
    }>;
    referencePrefix: Readonly<{
        changeRequest: "#";
        issue: "#";
    }>;
    iconId: "github";
    instance: Readonly<{
        form: "host";
        defaultInstances: readonly string[];
        normalize: typeof normalizeGitHubInstance;
        origin: (instance: string) => URL;
    }>;
    repositoryPath: "owner/name";
    capabilities: Readonly<{
        projects: true;
        issues: true;
        changeRequests: true;
        draftChangeRequests: true;
        draftConversion: true;
        merge: Readonly<{
            methods: readonly ["merge", "squash", "rebase"];
        }>;
        ci: true;
        comments: true;
        commentEdit: true;
        reviews: true;
        state: true;
        labels: true;
        reviewers: true;
        reviewThreads: Readonly<{
            start: false;
            reply: true;
            resolve: true;
        }>;
        reviewDismiss: "others";
        reviewDrafts: Readonly<{
            fileComments: true;
        }>;
        uploads: true;
        stacks: true;
        changeRequestPatch: true;
        liveSummaries: true;
        referencePicker: true;
        multipleAccounts: true;
        discussions: true;
    }>;
    authMethods: Readonly<{
        device: true;
        pat: true;
        cli: Readonly<{
            tool: "gh";
        }>;
    }>;
    transport: Readonly<{
        httpsUsername: Readonly<{
            kind: "fixed";
            value: "x-access-token";
        }>;
        managedHttpsInstances: (instance: string) => boolean;
        appendDotGitToHttpsClone: false;
    }>;
    urls: Readonly<{
        thread: Readonly<{
            hosts: readonly string[];
            pattern: RegExp;
        }>;
    }>;
    trackedItems: Readonly<{
        nestedOwners: false;
        defaultInstance: "github.com";
        batchLimit: 100;
    }>;
    limits: Readonly<{
        commentMaxLength: 65536;
        reviewerId: RegExp;
        labelsMax: 100;
        reviewersMax: 50;
    }>;
    identity: Readonly<{
        noReplyEmail: (user: {
            login?: string;
            id?: number | string | undefined;
        } | null | undefined) => string | null;
    }>;
    settings: readonly (Readonly<{
        key: "instance";
        type: "instance-url";
        secret: false;
        scope: "instance";
    }> | Readonly<{
        key: "token";
        type: "personal-access-token";
        secret: true;
        scope: "instance";
    }>)[];
    instances: Readonly<{
        legacyFlow: Readonly<{
            instance: "github.com";
            kind: "github-com-device";
        }>;
    }>;
    presentation: Readonly<{
        sharedNumberSpace: true;
        abbreviation: "PR";
        promptNoun: "pull request";
        icon: Readonly<{
            sprite: "github";
            filledSprite: "github-fill";
        }>;
        instances: Readonly<{
            multiple: true;
            allowLoopbackHttp: false;
            allowPort: false;
            reserved: readonly string[];
            placeholder: "https://github.example.com";
        }>;
        cliTransport: true;
        token: Readonly<{
            scopes: readonly string[];
            createPath: "/settings/tokens";
        }>;
        urls: Readonly<{
            changeRequest: readonly string[];
            issue: readonly string[];
            discussion: readonly string[];
            commit: readonly string[];
            user: readonly string[];
        }>;
        features: Readonly<{
            referenceSearch: true;
            referenceDetail: true;
            listStatuses: true;
            referencesAcross: true;
            startThread: false;
            authorCanReview: false;
            projectUploads: true;
            absoluteProjectUploads: true;
            issueCloseReason: true;
            issueAssignees: true;
            issueCloseReasonWrite: true;
            issueEdit: true;
            baseChange: true;
            updateBranch: true;
            rebase: true;
            changeRequestEdit: true;
            commentEdit: true;
            advancedSearch: true;
            reviewDrafts: true;
            reviewDraftFileComments: true;
            changeRequestTemplates: readonly never[];
        }>;
    }>;
    routeAliases: Readonly<{
        authAliasPrefix: "/api/github";
        retiredGet: readonly string[];
        retiredPost: readonly string[];
        extraAuthAliases: Readonly<{
            '/auth/gh-cli': "/auth/cli";
        }>;
    }>;
}>;
export {};

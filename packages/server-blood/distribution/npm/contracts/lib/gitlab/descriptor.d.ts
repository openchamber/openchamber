export declare const gitlabDescriptor: Readonly<{
    id: "gitlab";
    label: "GitLab";
    terminology: Readonly<{
        changeRequest: "mergeRequest";
        ci: "pipeline";
    }>;
    referencePrefix: Readonly<{
        changeRequest: "!";
        issue: "#";
    }>;
    iconId: "gitlab";
    instance: Readonly<{
        form: "origin";
        defaultInstances: readonly string[];
        normalize: (raw: string | undefined) => string;
        origin: (instance: string) => URL;
    }>;
    repositoryPath: "namespace/name";
    capabilities: Readonly<{
        projects: true;
        issues: true;
        changeRequests: true;
        draftChangeRequests: true;
        draftConversion: true;
        merge: Readonly<{
            methods: readonly ["merge", "squash"];
        }>;
        ci: true;
        comments: true;
        commentEdit: true;
        reviews: true;
        state: true;
        labels: true;
        reviewers: true;
        reviewThreads: Readonly<{
            start: true;
            reply: true;
            resolve: true;
        }>;
        reviewDismiss: "own";
        reviewDrafts: Readonly<{
            fileComments: true;
        }>;
        uploads: true;
        stacks: true;
        changeRequestPatch: true;
        liveSummaries: true;
        referencePicker: false;
        multipleAccounts: true;
    }>;
    authMethods: Readonly<{
        device: true;
        pat: true;
        cli: Readonly<{
            tool: "glab";
        }>;
    }>;
    transport: Readonly<{
        httpsUsername: Readonly<{
            kind: "fixed";
            value: "oauth2";
        }>;
        managedHttpsInstances: "any";
        appendDotGitToHttpsClone: true;
    }>;
    urls: Readonly<{
        thread: Readonly<{
            hosts: "any";
            pattern: RegExp;
        }>;
    }>;
    trackedItems: Readonly<{
        nestedOwners: true;
        defaultInstance: null;
        batchLimit: 50;
    }>;
    limits: Readonly<{
        commentMaxLength: 1000000;
        reviewerId: RegExp;
        labelsMax: 100;
        reviewersMax: 50;
    }>;
    identity: Readonly<{
        noReplyEmail: null;
    }>;
    settings: readonly (Readonly<{
        key: "instance";
        type: "instance-url";
        secret: false;
        scope: "instance";
    }> | Readonly<{
        key: "sshUrl";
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
        legacyFlow: null;
    }>;
    presentation: Readonly<{
        sharedNumberSpace: false;
        abbreviation: "MR";
        promptNoun: "merge request";
        icon: Readonly<{
            sprite: "gitlab";
        }>;
        instances: Readonly<{
            multiple: true;
            allowLoopbackHttp: true;
            allowPort: true;
            reserved: readonly never[];
            placeholder: "https://gitlab.example.com";
        }>;
        cliTransport: false;
        token: Readonly<{
            scopes: readonly string[];
            createPath: "/-/user_settings/personal_access_tokens";
        }>;
        urls: Readonly<{
            changeRequest: readonly string[];
            issue: readonly string[];
            commit: readonly string[];
            user: readonly string[];
        }>;
        features: Readonly<{
            referenceSearch: false;
            referenceDetail: false;
            listStatuses: false;
            referencesAcross: false;
            startThread: true;
            reviewDrafts: true;
            reviewDraftFileComments: true;
            authorCanReview: true;
            projectUploads: true;
            issueCloseReason: false;
            issueAssignees: true;
            issueEdit: true;
            baseChange: true;
            updateBranch: false;
            rebase: true;
            changeRequestEdit: true;
            commentEdit: true;
            changeRequestTemplates: readonly string[];
        }>;
    }>;
}>;

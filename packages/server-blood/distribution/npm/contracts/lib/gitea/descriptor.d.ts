import { normalizeGiteaInstance } from './instance.js';
export declare const giteaDescriptor: Readonly<{
    id: "gitea";
    label: "Gitea";
    terminology: Readonly<{
        changeRequest: "pullRequest";
        ci: "checks";
    }>;
    referencePrefix: Readonly<{
        changeRequest: "#";
        issue: "#";
    }>;
    iconId: "gitea";
    instance: Readonly<{
        form: "origin";
        defaultInstances: readonly never[];
        normalize: typeof normalizeGiteaInstance;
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
            reply: false;
            resolve: false;
        }>;
        reviewDismiss: "others";
        reviewUndismiss: true;
        reviewDrafts: Readonly<{
            fileComments: false;
        }>;
        uploads: false;
        stacks: false;
        changeRequestPatch: true;
        liveSummaries: true;
        referencePicker: true;
        multipleAccounts: true;
    }>;
    authMethods: Readonly<{
        device: false;
        pat: true;
        cli: Readonly<{
            tool: "gt";
        }>;
    }>;
    transport: Readonly<{
        httpsUsername: Readonly<{
            kind: "login";
        }>;
        managedHttpsInstances: "any";
        appendDotGitToHttpsClone: false;
    }>;
    urls: Readonly<{
        thread: Readonly<{
            hosts: "any";
            pattern: RegExp;
        }>;
    }>;
    trackedItems: Readonly<{
        nestedOwners: false;
        defaultInstance: null;
        batchLimit: 50;
    }>;
    limits: Readonly<{
        commentMaxLength: 65536;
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
        sharedNumberSpace: true;
        abbreviation: "PR";
        promptNoun: "pull request";
        icon: Readonly<{
            path: string;
        }>;
        instances: Readonly<{
            multiple: true;
            allowLoopbackHttp: true;
            allowPort: true;
            reserved: readonly never[];
            placeholder: "https://gitea.example.com";
        }>;
        cliTransport: false;
        token: Readonly<{
            scopes: readonly string[];
            createPath: "/user/settings/applications";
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
            referencesAcross: true;
            startThread: false;
            reviewDrafts: true;
            reviewDraftFileComments: false;
            authorCanReview: false;
            projectUploads: false;
            issueCloseReason: false;
            issueAssignees: true;
            issueEdit: true;
            baseChange: true;
            updateBranch: true;
            rebase: false;
            changeRequestEdit: true;
            commentEdit: true;
            changeRequestTemplates: readonly string[];
        }>;
    }>;
}>;

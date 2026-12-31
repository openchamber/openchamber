import { normalizeGerritInstance } from './instance.js';
export declare const gerritDescriptor: Readonly<{
    id: "gerrit";
    label: "Gerrit";
    terminology: Readonly<{
        changeRequest: "change";
        ci: "checks";
    }>;
    referencePrefix: Readonly<{
        changeRequest: "#";
        issue: "#";
    }>;
    iconId: "gerrit";
    instance: Readonly<{
        form: "origin";
        defaultInstances: readonly never[];
        normalize: typeof normalizeGerritInstance;
        origin: (instance: string) => URL;
    }>;
    repositoryPath: "path";
    projectPathOfRemote: ({ protocol, path }: {
        protocol: string;
        path: string;
    }) => string;
    capabilities: Readonly<{
        projects: true;
        issues: false;
        changeRequests: true;
        draftChangeRequests: true;
        draftConversion: true;
        merge: Readonly<{
            methods: readonly ["submit"];
        }>;
        ci: false;
        comments: true;
        commentEdit: false;
        reviews: true;
        reviewModel: "votes";
        revisions: true;
        createVia: "push";
        state: true;
        labels: false;
        reviewers: true;
        reviewThreads: Readonly<{
            start: false;
            reply: true;
            resolve: false;
        }>;
        reviewDrafts: Readonly<{
            fileComments: true;
        }>;
        uploads: false;
        stacks: true;
        changeRequestPatch: true;
        liveSummaries: true;
        referencePicker: false;
        multipleAccounts: true;
    }>;
    authMethods: Readonly<{
        device: false;
        pat: true;
        cli: false;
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
        nestedOwners: true;
        defaultInstance: null;
        batchLimit: 50;
    }>;
    limits: Readonly<{
        commentMaxLength: 16384;
        reviewerId: RegExp;
        labelsMax: 0;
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
        key: "username";
        type: "username";
        secret: false;
        scope: "instance";
    }> | Readonly<{
        key: "token";
        type: "http-password";
        secret: true;
        scope: "instance";
    }>)[];
    instances: Readonly<{
        legacyFlow: null;
    }>;
    presentation: Readonly<{
        sharedNumberSpace: true;
        abbreviation: "CL";
        promptNoun: "change";
        icon: Readonly<{
            path: string;
        }>;
        instances: Readonly<{
            multiple: true;
            allowLoopbackHttp: true;
            allowPort: true;
            reserved: readonly never[];
            placeholder: "https://gerrit.example.com";
        }>;
        cliTransport: false;
        token: Readonly<{
            scopes: readonly never[];
            createPath: "/settings/#HTTPCredentials";
        }>;
        urls: Readonly<{
            changeRequest: readonly string[];
            issue: readonly never[];
        }>;
        features: Readonly<{
            referenceSearch: false;
            referenceDetail: false;
            listStatuses: false;
            referencesAcross: false;
            startThread: false;
            reviewDrafts: true;
            reviewDraftFileComments: true;
            authorCanReview: true;
            projectUploads: false;
            issueCloseReason: false;
            commentEdit: false;
            changeRequestTemplates: readonly never[];
            branchHeads: false;
            submitRequirements: true;
        }>;
    }>;
}>;

import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type {
  SourceControlAuthAccount,
  SourceControlAuthStatus,
  SourceControlCapabilities,
  SourceControlIdentity,
} from "@/lib/source-control/types";

import type { ProviderAccountsAPI } from "./provider-instance-accounts";

export type ProviderInstanceAccountsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "token" | "connected" | "chooser" | "unreachable";
  descriptor: SourceControlProviderDescriptor;
  identity: SourceControlIdentity;
  status: SourceControlAuthStatus;
};

type Method = "device" | "pat" | "cli";

const descriptor = (methods: Method[], fields: SourceControlProviderDescriptor["settings"]["fields"]): SourceControlProviderDescriptor => ({
  id: "acme",
  label: "Acme Forge",
  order: 5,
  terminology: {
    changeRequest: "pullRequest",
    changeRequestPrefix: "#",
    issuePrefix: "#",
    sharedNumberSpace: true,
    abbreviation: "PR",
    promptNoun: "pull request",
    ci: "checks",
  },
  icon: { path: "M12 2L2 22h20L12 2z" },
  repository: { nestedNamespaces: false },
  instances: {
    format: "origin",
    defaultInstance: null,
    multiple: true,
    allowLoopbackHttp: true,
    allowPort: true,
    reserved: [],
    placeholder: "https://forge.example.com",
  },
  auth: {
    methods,
    cliTransport: false,
    cliName: "forge",
    token: { scopes: ["repo", "read:user"], createPath: "/user/settings/applications" },
  },
  settings: { fields },
  urls: {
    changeRequest: ["/{owner}/{repo}/pulls/{number}"],
    issue: ["/{owner}/{repo}/issues/{number}"],
    discussion: [],
    commit: ["/{owner}/{repo}/commit/{sha}"],
    user: ["/{user}"],
  },
  features: {
    referenceSearch: false,
    referenceDetail: false,
    listStatuses: false,
    referencesAcross: false,
    startThread: false,
    reviewDrafts: false,
    reviewDraftFileComments: false,
    reviews: true,
    authorCanReview: false,
    projectUploads: false,
    absoluteProjectUploads: false,
    issueCloseReason: true,
    issueAssignees: true,
    issueCloseReasonWrite: false,
    issueEdit: true,
    baseChange: true,
    updateBranch: true,
    rebase: false,
    changeRequestEdit: true,
    changeRequestTemplates: [],
    changeRequestPatch: true,
    reviewModel: "verdict",
    revisions: false,
    submitRequirements: false,
    createByPush: false,
    branchHeads: true,
    discussions: false,
    advancedSearch: true,
    commentEdit: true,
  },
});

const INSTANCE_FIELD = { id: "instance", kind: "instance-url", secret: false } as const;
const TOKEN_FIELD = { id: "token", kind: "personal-access-token", secret: true } as const;
const USERNAME_FIELD = { id: "username", kind: "username", secret: false } as const;
const SSH_FIELD = { id: "sshUrl", kind: "unknown", secret: false } as const;

const identity = (instance: string, extra: Partial<SourceControlIdentity> = {}): SourceControlIdentity => ({
  provider: "acme",
  instance,
  ...extra,
});

const account = (
  owner: SourceControlIdentity,
  id: string,
  username: string,
  source: SourceControlAuthAccount["source"],
  current: boolean,
  status: SourceControlAuthAccount["status"],
): SourceControlAuthAccount => ({
  id,
  credentialId: `cred_${id}`,
  credentialRevision: 1,
  providerUserId: `user_${id}`,
  providerUserStatus: "available",
  user: { ...owner, id: `user_${id}`, username },
  current,
  source,
  status,
});

const disconnected = (owner: SourceControlIdentity): SourceControlAuthStatus => ({ ...owner, status: "disconnected", connected: false });

const connectedIdentity = identity("https://git.northwind.example", {
  instanceSshUrl: "ssh://git@git.northwind.example:2222",
  instanceAliases: ["https://code.northwind.example"],
});

const connectedStatus = (owner: SourceControlIdentity): SourceControlAuthStatus => ({
  ...owner,
  status: "connected",
  connected: true,
  user: { ...owner, id: "user_1", username: "octo-cat" },
  accounts: [
    account(owner, "acct_oauth", "octo-cat", "oauth", true, "valid"),
    account(owner, "acct_pat", "build-bot-with-a-long-name", "pat", false, "invalid"),
  ],
  cli: { available: true, disabled: false, active: false },
});

const tokenIdentity = identity("https://forge.example.com");
const chooserIdentity = identity("https://chooser.example.com");
const unreachableIdentity = identity("https://offline.example.com");
const rtlIdentity = identity("https://rtl.example.com");
const narrowIdentity = identity("https://narrow.northwind.example", { instanceSshUrl: "ssh://git@narrow.northwind.example" });

export const providerInstanceAccountsStates: readonly ProviderInstanceAccountsState[] = [
  {
    id: "provider-instance-accounts-token",
    width: 560,
    direction: "ltr",
    kind: "token",
    descriptor: descriptor(["pat"], [INSTANCE_FIELD, USERNAME_FIELD, TOKEN_FIELD]),
    identity: tokenIdentity,
    status: disconnected(tokenIdentity),
  },
  {
    id: "provider-instance-accounts-connected",
    width: 560,
    direction: "ltr",
    kind: "connected",
    descriptor: descriptor(["device", "pat", "cli"], [INSTANCE_FIELD, TOKEN_FIELD, SSH_FIELD]),
    identity: connectedIdentity,
    status: connectedStatus(connectedIdentity),
  },
  {
    id: "provider-instance-accounts-chooser",
    width: 560,
    direction: "ltr",
    kind: "chooser",
    descriptor: descriptor(["device", "pat"], [INSTANCE_FIELD, TOKEN_FIELD]),
    identity: chooserIdentity,
    status: disconnected(chooserIdentity),
  },
  {
    id: "provider-instance-accounts-unreachable",
    width: 560,
    direction: "ltr",
    kind: "unreachable",
    descriptor: descriptor(["pat"], [INSTANCE_FIELD, TOKEN_FIELD]),
    identity: unreachableIdentity,
    status: { ...unreachableIdentity, status: "unreachable", connected: false },
  },
  {
    id: "provider-instance-accounts-narrow",
    width: 300,
    direction: "ltr",
    kind: "connected",
    descriptor: descriptor(["device", "pat", "cli"], [INSTANCE_FIELD, TOKEN_FIELD, SSH_FIELD]),
    identity: narrowIdentity,
    status: connectedStatus(narrowIdentity),
  },
  {
    id: "provider-instance-accounts-rtl",
    width: 560,
    direction: "rtl",
    kind: "token",
    descriptor: descriptor(["pat"], [INSTANCE_FIELD, USERNAME_FIELD, TOKEN_FIELD]),
    identity: rtlIdentity,
    status: disconnected(rtlIdentity),
  },
];

export const providerInstanceIdentities = providerInstanceAccountsStates.map((state) => state.identity);

const capabilities = (owner: SourceControlIdentity, methods: readonly Method[]): SourceControlCapabilities => ({
  identity: owner,
  authentication: true,
  authenticationMethods: {
    device: { available: methods.includes("device") },
    pat: { available: methods.includes("pat") },
    cli: { available: methods.includes("cli") },
  },
  multipleAccounts: true,
  projects: true,
  issues: true,
  changeRequests: true,
  draftChangeRequests: false,
  mergeChangeRequests: true,
  ci: true,
});

const stateOf = (owner: SourceControlIdentity) =>
  providerInstanceAccountsStates.find((state) => state.identity.instance === owner.instance);

export const fakeProviderAccountsApi = (onCall: (name: string) => void = () => {}): ProviderAccountsAPI & {
  authStatus: (owner: SourceControlIdentity) => Promise<SourceControlAuthStatus>;
  authInstances: () => Promise<SourceControlIdentity[]>;
} => ({
  capabilities: async (owner) => capabilities(owner, stateOf(owner)?.descriptor.auth.methods ?? []),
  authStatus: async (owner) => stateOf(owner)?.status ?? disconnected(owner),
  authInstances: async () => providerInstanceIdentities,
  authStart: async () => {
    onCall("authStart");
    return { flowId: "flow_1", userCode: "WDJB-MJHT", verificationUri: "https://forge.example.com/device", expiresIn: 900, interval: 600 };
  },
  authComplete: async () => ({ status: "pending" }),
  authSetToken: async (owner, token) => {
    onCall(`authSetToken:${token}`);
    return stateOf(owner)?.status ?? disconnected(owner);
  },
  authSetSshUrl: async (_owner, sshUrl) => {
    onCall(`authSetSshUrl:${sshUrl ?? ""}`);
    return { sshUrl };
  },
  setInstanceAliases: async (_owner, aliases) => {
    onCall(`setInstanceAliases:${aliases.join(",")}`);
    return { aliases };
  },
  authDisconnect: async (_owner, accountId) => {
    onCall(`authDisconnect:${accountId}`);
    return { removed: true };
  },
  authActivate: async (owner, accountId) => {
    onCall(`authActivate:${accountId}`);
    return stateOf(owner)?.status ?? disconnected(owner);
  },
  authSetCliDisabled: async (_owner, disabled) => {
    onCall(`authSetCliDisabled:${disabled}`);
    return { disabled };
  },
});

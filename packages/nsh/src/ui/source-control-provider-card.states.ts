import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import type { SourceControlProviderCardProps } from "./source-control-provider-card";

export type SourceControlProviderCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const acmeFixtureDescriptor: SourceControlProviderDescriptor = {
  id: "acme",
  label: "Acme Forge",
  order: 5,
  terminology: {
    changeRequest: "pullRequest", changeRequestPrefix: "#", issuePrefix: "#",
    sharedNumberSpace: true, abbreviation: "PR", promptNoun: "pull request", ci: "checks",
  },
  icon: { path: "M12 2L2 22h20L12 2z" },
  repository: { nestedNamespaces: false },
  instances: {
    format: "origin", defaultInstance: null, multiple: true, allowLoopbackHttp: true, allowPort: true,
    reserved: [], placeholder: "https://forge.example.com",
  },
  auth: { methods: ["pat"], cliTransport: false, token: { scopes: ["repo"], createPath: "/user/settings/applications" } },
  settings: {
    fields: [
      { id: "instance", kind: "instance-url", secret: false },
      { id: "token", kind: "personal-access-token", secret: true },
    ],
  },
  urls: {
    changeRequest: ["/{owner}/{repo}/pulls/{number}"], issue: ["/{owner}/{repo}/issues/{number}"], discussion: [],
    commit: ["/{owner}/{repo}/commit/{sha}"], user: ["/{user}"],
  },
  features: {
    referenceSearch: false, referenceDetail: false, listStatuses: false, referencesAcross: false,
    startThread: false, reviewDrafts: false, reviewDraftFileComments: false, reviews: true, authorCanReview: false, projectUploads: false, absoluteProjectUploads: false, issueCloseReason: true,
    issueAssignees: true, issueCloseReasonWrite: false, issueEdit: true, baseChange: true, updateBranch: true, rebase: false, changeRequestEdit: true,
    changeRequestTemplates: [], changeRequestPatch: true, reviewModel: "verdict", revisions: false,
    submitRequirements: false, createByPush: false, branchHeads: true, discussions: false, advancedSearch: true, commentEdit: true,
  },
};

export const sourceControlProviderCardStates: readonly SourceControlProviderCardState[] = [
  { id: "source-control-provider-card-base", width: 560, direction: "ltr" },
  { id: "source-control-provider-card-narrow", width: 280, direction: "ltr" },
  { id: "source-control-provider-card-rtl", width: 560, direction: "rtl" },
];

export const fixtureProviderSettings = {
  providerSettingsCopy: () => ({
    description: "settings.sourceControl.provider.description.pullRequest",
    connected: "settings.sourceControl.provider.status.connected",
    notConnected: "settings.sourceControl.provider.status.notConnected",
    operationFailed: "settings.sourceControl.instance.status.operationFailed",
    tokenRejected: "settings.sourceControl.token.rejected",
    tokenLabel: "settings.sourceControl.token.label",
    tokenInfo: "settings.sourceControl.token.info",
    createToken: "settings.sourceControl.token.create",
    tokenScopes: "settings.sourceControl.token.scopes",
    deviceLabel: "settings.sourceControl.device.label",
    connect: "settings.sourceControl.actions.connect",
    deviceWaiting: "settings.sourceControl.device.waiting",
    openProvider: "settings.sourceControl.actions.openProvider",
    cliLabel: "settings.sourceControl.cli.label",
    cliInfo: "settings.sourceControl.cli.info",
    enableCli: "settings.sourceControl.cli.enable",
    disableCli: "settings.sourceControl.cli.disable",
    useCli: "settings.sourceControl.cli.use",
    instancesTitle: "settings.sourceControl.instance.othersTitle",
    instanceLabel: "settings.sourceControl.instance.label",
    instanceInfo: "settings.sourceControl.instance.infoPrivateHttp",
    useInstance: "settings.sourceControl.instance.use",
    addInstance: "settings.sourceControl.instance.add",
    updateApp: "settings.sourceControl.provider.updateApp",
  }),
  hasUnknownSettingsField: (descriptor: SourceControlProviderDescriptor) => descriptor.settings.fields.some((field) => field.kind === "unknown"),
  needsInsecureHttpConfirmation: (instance: string) => instance.startsWith("http://") && !instance.startsWith("http://localhost"),
  normalizeInstanceInput: (_descriptor: SourceControlProviderDescriptor, raw: string) => {
    const value = raw.trim().replace(/\/+$/, "");
    return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(value) ? value.toLowerCase() : null;
  },
  asksForUsername: (descriptor: SourceControlProviderDescriptor) => descriptor.settings.fields.some((field) => field.kind === "username"),
  tokenCreationUrl: (descriptor: SourceControlProviderDescriptor, instance: string) =>
    descriptor.auth.token?.createPath ? `${instance}${descriptor.auth.token.createPath}` : null,
} satisfies NonNullable<SourceControlProviderCardProps["sourceControlProviderSettings"]>;

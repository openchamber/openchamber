import { GITHUB_SOURCE_CONTROL_IDENTITY } from "@/lib/source-control/identity";
import type { SourceControlAuthStatus } from "@/lib/source-control/types";

export type GitHubComAccountSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

const user = (id: string, username: string) => ({ ...GITHUB_SOURCE_CONTROL_IDENTITY, id, username });

export const gitHubFixtureStatus: SourceControlAuthStatus = {
  ...GITHUB_SOURCE_CONTROL_IDENTITY,
  status: "connected",
  connected: true,
  user: user("user-one", "octocat"),
  accounts: [
    {
      id: "account-one",
      credentialId: "account-one",
      credentialRevision: 1,
      providerUserId: "github.com#user-one",
      providerUserStatus: "available",
      user: user("user-one", "octocat"),
      current: true,
      source: "oauth",
      status: "valid",
    },
    {
      id: "account-two",
      credentialId: "account-two",
      credentialRevision: 1,
      providerUserId: "github.com#user-two",
      providerUserStatus: "available",
      user: user("user-two", "monalisa"),
      current: false,
      source: "cli",
      status: "invalid",
    },
  ],
};

export const gitHubComAccountSectionStates: readonly GitHubComAccountSectionState[] = [
  { id: "git-hub-com-account-section-base", width: 560, direction: "ltr" },
  { id: "git-hub-com-account-section-narrow", width: 280, direction: "ltr" },
  { id: "git-hub-com-account-section-rtl", width: 560, direction: "rtl" },
];

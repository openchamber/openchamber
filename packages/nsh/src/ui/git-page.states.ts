import type { GitIdentityProfile } from "@/lib/api/git-identity";

export const gitPageGlobalIdentity: GitIdentityProfile = {
  id: "global",
  name: "System identity",
  userName: "Ada Lovelace",
  userEmail: "ada@example.com",
  transport: "system",
};

export const gitPageProfiles: GitIdentityProfile[] = [
  { id: "work", name: "Work", userName: "Ada Lovelace", userEmail: "ada@company.example", icon: "briefcase", color: "keyword", transport: "system" },
  {
    id: "github",
    name: "GitHub account",
    userName: "ada",
    userEmail: "ada@users.noreply.github.com",
    icon: "heart",
    color: "error",
    transport: "account",
    account: { provider: "github", instance: "github.com", accountId: "acc_ada" },
  },
  { id: "laptop", name: "Laptop key with a name long enough to be cut at the end of the row", userName: "Ada", userEmail: "ada@laptop.local", icon: "code", transport: "ssh", sshCredentialId: null },
];

export const GIT_PAGE_DEFAULT_ID = "work";

export type GitPageState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
};

export const gitPageStates: readonly GitPageState[] = [
  { id: "git-page-base", width: 760, height: 900, direction: "ltr" },
  { id: "git-page-narrow", width: 380, height: 1100, direction: "ltr" },
  { id: "git-page-rtl", width: 760, height: 900, direction: "rtl" },
];

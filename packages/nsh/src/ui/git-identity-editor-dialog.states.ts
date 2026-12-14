import type { GitIdentityProfile } from "@/lib/api/git-identity";

export type GitIdentityEditorDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  profileId: string;
};

export const gitIdentityProfiles: GitIdentityProfile[] = [
  {
    id: "work",
    name: "Work",
    userName: "Alice Smith",
    userEmail: "alice@example.com",
    transport: "account",
    account: { provider: "github", instance: "github.com", accountId: "alice" },
    color: "error",
    icon: "briefcase",
  },
  {
    id: "signer",
    name: "Signed commits for the open source projects I maintain on weekends",
    userName: "Alice Smith",
    userEmail: "alice.smith.open.source@example.com",
    transport: "system",
    signCommits: true,
    signingKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGx7",
    color: "string",
    icon: "code",
  },
];

export const gitGlobalIdentity: GitIdentityProfile = {
  id: "global",
  name: "Global identity",
  userName: "Alice",
  userEmail: "alice@home.example",
  transport: "system",
};

export const gitIdentityEditorDialogStates: readonly GitIdentityEditorDialogState[] = [
  { id: "git-identity-editor-dialog-edit", width: 320, direction: "ltr", profileId: "work" },
  { id: "git-identity-editor-dialog-new", width: 320, direction: "ltr", profileId: "new" },
  { id: "git-identity-editor-dialog-global", width: 320, direction: "ltr", profileId: "global" },
  { id: "git-identity-editor-dialog-signing", width: 320, direction: "ltr", profileId: "signer" },
  { id: "git-identity-editor-dialog-rtl", width: 320, direction: "rtl", profileId: "work" },
];

export const profileById = (id: string): GitIdentityProfile | undefined =>
  id === "global" ? gitGlobalIdentity : gitIdentityProfiles.find((profile) => profile.id === id);

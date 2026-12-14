import type { SourceControlAuthAccount } from "@/lib/source-control/types";

export type SourceControlAccountListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  accounts: SourceControlAuthAccount[];
};

const AVATAR =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

type Person = { id: string; username: string; name?: string; avatarUrl?: string; provider?: string };

const account = (
  person: Person,
  id: string,
  source: SourceControlAuthAccount["source"],
  extra: Partial<Pick<SourceControlAuthAccount, "current" | "status">> = {},
): SourceControlAuthAccount => ({
  id,
  credentialId: `cred-${id}`,
  credentialRevision: 1,
  providerUserId: person.id,
  providerUserStatus: "available",
  user: {
    provider: person.provider ?? "github",
    instance: "github.com",
    id: person.id,
    username: person.username,
    name: person.name,
    avatarUrl: person.avatarUrl,
  },
  current: extra.current ?? false,
  source,
  status: extra.status ?? "valid",
});

const octo: Person = { id: "1", username: "octocat", name: "The Octocat" };
const avatar: Person = { id: "2", username: "monalisa", name: "Mona Lisa", avatarUrl: AVATAR };
const longName: Person = { id: "3", username: "very-long-username-for-the-narrow-frame", name: "Олександра Костянтинівна Перепелиця-Широкосмуга" };
const arabic: Person = { id: "4", username: "sami", name: "سامي الأحمد" };

export const sourceControlAccountLabels = {
  sources: { oauth: "Signed in with GitHub", pat: "Personal access token", cli: "GitHub CLI" } satisfies Record<SourceControlAuthAccount["source"], string>,
  invalid: "Needs sign-in again",
  current: "Current",
  action: "Remove",
};

export const sourceControlAccountListStates: readonly SourceControlAccountListState[] = [
  { id: "accounts-single", width: 480, direction: "ltr", accounts: [account(octo, "a1", "oauth", { current: true })] },
  {
    id: "accounts-credentials",
    width: 480,
    direction: "ltr",
    accounts: [
      account(octo, "a2", "oauth", { current: true }),
      account(octo, "4f2a9c1e-7b3d-4e8f-9a01-123456789abc", "pat"),
      account(octo, "9b8c7d6e-1a2b-4c3d-8e9f-abcdefabcdef", "pat", { status: "invalid" }),
    ],
  },
  {
    id: "accounts-people",
    width: 480,
    direction: "ltr",
    accounts: [account(octo, "a3", "cli"), account(avatar, "a4", "oauth", { current: true })],
  },
  { id: "accounts-narrow", width: 240, direction: "ltr", accounts: [account(longName, "a5", "pat", { status: "invalid" })] },
  { id: "accounts-rtl", width: 480, direction: "rtl", accounts: [account(arabic, "a6", "oauth"), account(arabic, "a7", "cli", { current: true })] },
];

import type { CredentialConnection, SignInMethod } from "@/components/sections/providers/providerAuth";

export type ProviderAuthMethodCardsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  showApiKey: boolean;
  signInMethods: readonly SignInMethod[];
  credentials: readonly CredentialConnection[];
  withAccounts: boolean;
  activeId: string | null;
  inUseWithoutCredential: "key" | "oauth" | "external" | null;
  canAdd: boolean;
};

const oauth: SignInMethod = { id: "claude-max", type: "oauth", label: "Claude Pro or Max" };
const oauthConsole: SignInMethod = { id: "console", type: "oauth", label: "Anthropic Console" };
const external: SignInMethod = { id: "gh-cli", type: "external", label: "GitHub CLI" };

const credential = (id: string, label: string, method: CredentialConnection["method"], needsAuth = false): CredentialConnection => {
  const connection: CredentialConnection = { type: "credential", id, label, method };
  if (needsAuth) connection.status = { status: "needs_auth", message: "Token expired" };
  return connection;
};

const base = {
  width: 560,
  direction: "ltr",
  showApiKey: true,
  signInMethods: [],
  credentials: [],
  withAccounts: true,
  activeId: null,
  inUseWithoutCredential: null,
  canAdd: true,
} as const;

export const providerAuthMethodCardsStates: readonly ProviderAuthMethodCardsState[] = [
  { id: "provider-auth-method-cards-key-only", ...base },
  {
    id: "provider-auth-method-cards-accounts",
    ...base,
    signInMethods: [oauth, oauthConsole],
    credentials: [credential("cred_1", "work@example.com", "oauth"), credential("cred_2", "Personal key", "key")],
    activeId: "cred_1",
  },
  {
    id: "provider-auth-method-cards-needs-auth",
    ...base,
    signInMethods: [oauth],
    credentials: [credential("cred_3", "expired@example.com", "oauth", true)],
  },
  {
    id: "provider-auth-method-cards-read-only",
    ...base,
    signInMethods: [oauth],
    credentials: [credential("cred_4", "Team key", "key")],
    canAdd: false,
  },
  { id: "provider-auth-method-cards-external", ...base, showApiKey: false, signInMethods: [external] },
  { id: "provider-auth-method-cards-in-use", ...base, signInMethods: [oauth], inUseWithoutCredential: "key", withAccounts: false },
  { id: "provider-auth-method-cards-narrow", ...base, width: 300, signInMethods: [oauth] },
  { id: "provider-auth-method-cards-rtl", ...base, direction: "rtl", signInMethods: [oauth] },
];

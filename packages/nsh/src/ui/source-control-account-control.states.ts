import type { SourceControlAuthAccount, SourceControlAuthStatus, SourceControlIdentity } from "@/lib/api/types";

export const SOURCE_CONTROL_AVATAR =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAAA8CAIAAAAWtijjAAAAdElEQVR4nO3QMQ0AIADAMPRhCZNIwgEfYUeTCVg65tq6NL4fxAMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQE874guajmxkBBkAAAAASUVORK5CYII=";

const account = (
  id: string,
  user: { username: string; name?: string; avatarUrl?: string },
  current: boolean,
  source: SourceControlAuthAccount["source"],
): SourceControlAuthAccount => ({
  id,
  credentialId: `credential-${id}`,
  credentialRevision: 1,
  providerUserId: `user-${id}`,
  providerUserStatus: "available",
  user: { id: `user-${id}`, provider: "github", instance: "github.com", ...user },
  current,
  source,
  status: "valid",
});

const connected = (identity: SourceControlIdentity, user: { username: string; avatarUrl?: string }, accounts: SourceControlAuthAccount[]): SourceControlAuthStatus => ({
  ...identity,
  status: "connected",
  connected: true,
  user: { id: `user-${user.username}`, provider: identity.provider, instance: identity.instance, ...user },
  accounts,
});

export type SourceControlAccountControlState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  identity: SourceControlIdentity;
  status: SourceControlAuthStatus;
};

const identityOf = (name: string): SourceControlIdentity => ({ provider: "github", instance: `${name}.github.example.com` });

const many = (identity: SourceControlIdentity) => [
  account("work", { username: "octocat", name: "The Octocat", avatarUrl: SOURCE_CONTROL_AVATAR }, true, "oauth"),
  account("personal", { username: "monalisa-with-a-rather-long-handle", name: "Mona Lisa Octocat of the very long display name" }, false, "pat"),
  account("cli", { username: "hubot" }, false, "cli"),
].map((entry) => ({ ...entry, id: `${identity.instance}-${entry.id}` }));

const disconnectedIdentity = identityOf("disconnected");
const avatarIdentity = identityOf("avatar");
const iconIdentity = identityOf("icon");
const manyIdentity = identityOf("many");
const rtlIdentity = identityOf("rtl");

export const sourceControlAccountControlStates: readonly SourceControlAccountControlState[] = [
  {
    id: "source-control-account-control-disconnected", width: 120, direction: "ltr", identity: disconnectedIdentity,
    status: { ...disconnectedIdentity, status: "disconnected", connected: false },
  },
  {
    id: "source-control-account-control-avatar", width: 120, direction: "ltr", identity: avatarIdentity,
    status: connected(avatarIdentity, { username: "octocat", avatarUrl: SOURCE_CONTROL_AVATAR }, [account("only", { username: "octocat" }, true, "oauth")]),
  },
  {
    id: "source-control-account-control-icon", width: 120, direction: "ltr", identity: iconIdentity,
    status: connected(iconIdentity, { username: "" }, []),
  },
  {
    id: "source-control-account-control-many", width: 120, direction: "ltr", identity: manyIdentity,
    status: connected(manyIdentity, { username: "octocat", avatarUrl: SOURCE_CONTROL_AVATAR }, many(manyIdentity)),
  },
  {
    id: "source-control-account-control-rtl", width: 120, direction: "rtl", identity: rtlIdentity,
    status: connected(rtlIdentity, { username: "octocat" }, many(rtlIdentity)),
  },
];

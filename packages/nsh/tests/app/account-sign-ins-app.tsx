import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { SourceControlIdentity } from "@/lib/api/types";
import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { AccountPageHost } from "../../src/app/settings-pages/account-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const forge = { ...githubLikeDescriptor(), id: "forge", label: "Forge" };
const INSTANCE = "https://code.example.test";
const synced = { state: "idle", lastSyncedAt: null, namespaces: {} };
const linear = { provider: "linear", account: "product", label: "product", instance: null, devices: ["d1"], action: { type: "linear" } };
const sent = signal<readonly string[]>([]);
let connected = false;
let logins = [
  { provider: "forge", account: "review", label: "review", instance: INSTANCE, devices: ["d1"], action: { type: "source-control", provider: "forge", instance: INSTANCE } },
  { provider: "claude-code", account: "cli", label: "cli", instance: null, devices: ["d1"], action: { type: "claude-cli" } },
];

const answer = (path: string) => {
  if (path.endsWith("/openchamber-account/sign-ins")) return { logins };
  if (path.includes("/openchamber-account/keys")) {
    return { accounts: [{
      accountId: "a1", keys: "ready", syncs: true, draft: null, enrolment: null, enrolmentEnded: null, pendingEnrolments: [],
      devices: [{ id: "d1", name: "Studio", kind: "server", current: false }], generation: 1, waitingRevocations: 0, error: null,
    }] };
  }
  if (path.endsWith("/sync/status")) return { configured: true, policy: { accountSync: true, accountSyncSecrets: true }, kinds: {}, status: synced };
  if (path === "/api/plugin") return { location: { directory: "/project" }, data: [{ id: "test" }] };
  if (path === "/api/integration") {
    return { location: { directory: "/project" }, data: [{ id: "claude-code", name: "Claude Code", connections: [], methods: [{ type: "external", id: "claude-login", label: "Claude subscription" }] }] };
  }
  return { data: [] };
};

globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  return new Response(JSON.stringify(answer(url.pathname)), { status: 200, headers: { "Content-Type": "application/json" } });
};

const status = (identity: SourceControlIdentity) => {
  const user = { ...identity, id: "7", username: "review" };
  const account = { id: "x1", credentialId: "x1", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available", user, current: true, source: "pat", status: "valid" };
  return connected ? { ...identity, connected: true, status: "connected", user, accounts: [account] } : { ...identity, connected: false, status: "disconnected", accounts: [] };
};
const method = (available: boolean) => ({ available });

// SAFETY: the Account page reads only these members.
registerRuntimeAPIs({
  sourceControl: {
    providers: async () => [forge],
    authInstances: async () => [],
    authStatus: async (identity: SourceControlIdentity) => status(identity),
    capabilities: async (identity: SourceControlIdentity) => ({ identity, authenticationMethods: { device: method(false), pat: method(true), cli: method(false) } }),
    authSetToken: async (identity: SourceControlIdentity, token: string) => {
      sent.set([...sent(), `${identity.instance} ${token}`]);
      if (sent().length === 1) {
        logins = [...logins, linear];
        dispatchToolViewEvent({ type: "openchamber:account-sync-changed", properties: { status: synced } });
        throw new Error("The host did not answer");
      }
      connected = true;
      logins = logins.filter(({ provider }) => provider !== "forge");
      return status(identity);
    },
  },
} as never);

useOpenChamberAccountStore.setState({
  status: {
    available: true, apiHost: "api.example.test", production: true, signIn: null, reachable: true, machine: null,
    accounts: [{ id: "a1", email: "me@example.test", firstName: null, lastName: null, hasAvatar: false, managedBy: null, siteUrl: "https://example.test", signedInAt: 1, checkedAt: 1, owner: true }],
  },
});

mount(() => (
  <View class="h-full w-[700px]">
    <Text testID="sent">{sent().join(" ")}</Text>
    <AccountPageHost testID="account" />
  </View>
));

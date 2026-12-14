import { signal, View } from "nsh";

import type { SpaceEntry, SpaceGrant } from "@/lib/spaces/spaces-api";
import type { BlockReason } from "@/lib/spaces/space-access";
import { SpaceAccessDialog, type SpaceAccessHelpers } from "../../src/ui/space-access-dialog";
import { ACCESS_FRAME, accessEntry, accessJournal, accessLogins, accessProviders } from "../../src/ui/space-access-dialog.states";
import { probe } from "../probe";

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const REASONS = new Map<string, BlockReason>([
  ["not-on-allowlist", "not_on_list"],
  ["blocked-address", "private_address"],
  ["not-a-name", "address_not_name"],
  ["port", "port"],
  ["always-refused", "always_refused"],
]);

type ModelGrant = Extract<SpaceGrant, { kind: "model" | "login" | "custom" }>;
const isModelGrant = (grant: SpaceGrant): grant is ModelGrant => grant.kind === "model" || grant.kind === "login" || grant.kind === "custom";

const fixtureHelpers: SpaceAccessHelpers = {
  isDomainName: (value) => DOMAIN.test(value),
  providerGrantOf: (grants, providerId) => grants.filter(isModelGrant).find((grant) => grant.provider === providerId),
  providerAccessOf: (entry, providerId) => {
    const grant = fixtureHelpers.providerGrantOf(entry.grants, providerId);
    if (!grant) return "none";
    return entry.needsAccess.includes(grant.id) ? "needs_again" : "granted";
  },
  blockedAttemptsOf: (records) => {
    const attempts = new Map<string, { host: string; port: number; reason: BlockReason; count: number; last: string }>();
    for (const record of records) {
      if (!record.decision.startsWith("deny:")) continue;
      const reason = REASONS.get(record.decision.slice(5)) ?? "other";
      const key = `${reason}\u0000${record.host}\u0000${reason === "port" ? record.port : ""}`;
      const known = attempts.get(key);
      if (known) {
        known.count += 1;
        if (record.at > known.last) known.last = record.at;
      } else attempts.set(key, { host: record.host, port: record.port, reason, count: 1, last: record.at });
    }
    return Array.from(attempts.values()).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
  },
  usableHostLoginOf: (logins, providerId) => {
    const login = logins?.get(providerId);
    return login?.state === "usable" ? login : null;
  },
  defaultKeySource: (provider, login) => (login || !provider.key ? "login" : provider.storedKey ? "stored" : provider.key.envName ? "env" : "typed"),
  isAccessChoiceComplete: (provider, choice) => (provider.custom ? provider.custom.blocked === null : choice.source === "login" || Boolean(provider.key)),
  modelGrantOf: (provider) => ({ kind: "login", provider: provider.id }),
};

const NAMES = new Map([["openai", "ChatGPT"], ["github-copilot", "GitHub Copilot"]]);

export function SpaceAccessDialogFixture() {
  const entry = signal<SpaceEntry>(accessEntry);
  const opening = signal<string | null>(null);
  const logins = new Map(accessLogins.map((login) => [login.provider, { name: NAMES.get(login.provider) ?? login.provider, state: login.state, expires: login.expires }]));
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={ACCESS_FRAME}>
      <SpaceAccessDialog
        testID="access"
        target={{ spaceId: accessEntry.id, providerId: null }}
        entry={entry()}
        onClose={probe("access:close")}
        hostLogins={{ logins, refresh: probe("access:refreshLogins") }}
        providers={accessProviders}
        journal={{ state: { kind: "ready", journal: accessJournal }, refresh: probe("access:refreshJournal") }}
        domains={{
          open: (domain) => {
            probe(`access:openDomain:${domain}`)();
            opening.set(null);
            return Promise.resolve(true);
          },
          opening: opening(),
          error: null,
        }}
        grantAccess={(spaceId, request) => {
          probe(`access:grant:${request.provider}`)();
          return Promise.resolve({ kind: "login", id: `g-${request.provider}`, provider: request.provider, method: "chatgpt", url: "http://gatekeeper" });
        }}
        failureText={(failure) => failure.message}
        helpers={fixtureHelpers}
      />
    </View>
  );
}

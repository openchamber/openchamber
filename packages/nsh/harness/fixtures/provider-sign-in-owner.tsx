import { host, signal, View } from "nsh";

import type { CredentialConnection, SignInMethod } from "@/components/sections/providers/providerAuth";
import { ProviderAuthMethodCards } from "../../src/ui/provider-auth-method-cards";
import { ProviderOAuthMethods } from "../../src/ui/provider-o-auth-methods";
import type { ProviderOAuthIntegrationClient } from "../../src/ui/provider-o-auth-methods";
import { ATTEMPT_TIME } from "../../src/ui/provider-o-auth-methods.states";
import { probe } from "../probe";

const methods: SignInMethod[] = [{ id: "browser", type: "oauth", label: "Browser account" }];
const credentials: CredentialConnection[] = [
  { type: "credential", id: "cred_old", label: "old@example.com", method: "oauth" },
  { type: "credential", id: "cred_active", label: "active@example.com", method: "oauth" },
];
const answersLate = host.params.answer === "late";

type ClientOptions = { connected: () => Promise<void>; status: "pending" | "complete" };

const clientOf = (folder: string, options: ClientOptions): ProviderOAuthIntegrationClient => ({
  integration: {
    oauth: {
      connect: async () => {
        probe(`connect:${folder}`)();
        await options.connected();
        return { location: { directory: folder }, data: { attemptID: `attempt${folder}`, url: "", instructions: "Finish in the browser", mode: "auto", time: ATTEMPT_TIME } };
      },
      status: async () => ({
        location: { directory: folder },
        data: options.status === "complete" ? { status: "complete", time: ATTEMPT_TIME } : { status: "pending", time: ATTEMPT_TIME },
      }),
      complete: async () => undefined,
      cancel: async (input) => probe(`cancel:${folder}:${input.integrationID}:${input.attemptID}`)(),
    },
    connect: { external: () => new Promise(() => undefined) },
  },
});

export function ProviderSignInOwnerFixture() {
  const folder = signal("/a");
  const activeId = signal("cred_active");
  let answer = () => {};
  const late = new Promise<void>((resolve) => { answer = resolve; });
  const connected = () => answersLate ? late : Promise.resolve();
  const replacing = clientOf("/accounts", { status: "complete", connected: async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    activeId.set("cred_new");
  } });
  const accounts = () => {
    const active = activeId();
    return {
      activeId: active,
      unusedIds: new Set<string>(),
      busyId: null,
      canSwitch: true,
      showActive: true,
      renewStates: { cred_old: { status: "needs_signin" as const } },
      onActivate: () => {},
      onRename: () => {},
      onRemove: () => {},
      onReplacedAccount: async (old: CredentialConnection) => probe(`replaced:${old.id}:${active}`)(),
    };
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View testID="switch" style={{ width: 8, height: 8 }} onPress={() => folder.set("/b")} />
      <View testID="answer" style={{ width: 8, height: 8 }} onPress={() => answer()} />
      <Each of={[folder()]} key={(entry) => entry}>{() => (
        <ProviderOAuthMethods
          testID="sign-in"
          integrationId={`provider${folder()}`}
          methods={methods}
          directory={folder()}
          integrationClient={clientOf(folder(), { connected, status: "pending" })}
          onConnected={() => {}}
        />
      )}</Each>
      <View style={{ width: 560 }}>
        <ProviderAuthMethodCards
          testID="cards"
          integrationId="acme"
          showApiKey={false}
          keyMethod={undefined}
          signInIntegrationId="acme"
          signInMethods={methods}
          credentials={credentials}
          accounts={accounts()}
          inUseWithoutCredential={null}
          canAdd
          directory="/accounts"
          integrationClient={replacing}
          connectKey={async () => {}}
          onKeySaved={() => {}}
          onSignedIn={() => {}}
        />
      </View>
    </View>
  );
}

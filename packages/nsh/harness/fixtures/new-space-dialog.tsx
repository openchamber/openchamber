import { cleanup, host, signal, Text, View } from "nsh";

import type { HostLoginOffer, KeySourceChoice, SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";
import type { SpaceModelAccess } from "@/lib/spaces/space-creation";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { NewSpaceDialog } from "../../src/ui/new-space-dialog";
import {
  NEW_SPACE_CURRENT_PROVIDER,
  NEW_SPACE_FRAME,
  NEW_SPACE_PROJECT,
  NEW_SPACE_PROVIDERS,
  NEW_SPACE_TEST_ID,
  newSpaceFixtureScenario,
} from "../../src/ui/new-space-dialog.states";
import { probe } from "../probe";

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const usableHostLoginOf = (logins: ReadonlyMap<string, HostLoginOffer> | null, providerId: string) => {
  const login = logins?.get(providerId);
  return login?.state === "usable" ? login : null;
};

const defaultKeySource = (provider: SpaceModelProviderOption, login: HostLoginOffer | null): KeySourceChoice["source"] => {
  if (login || !provider.key) return "login";
  if (provider.storedKey) return "stored";
  return provider.key.envName ? "env" : "typed";
};

const isAccessChoiceComplete = (provider: SpaceModelProviderOption, choice: KeySourceChoice) => {
  if (provider.custom) return provider.custom.blocked === null;
  if (choice.source === "login") return true;
  if (!provider.key) return false;
  if (choice.source === "stored") return provider.storedKey;
  if (choice.source === "env") return ENV_NAME.test(choice.envName.trim());
  return choice.value.trim() !== "";
};

const modelGrantOf = (provider: SpaceModelProviderOption, choice: KeySourceChoice): SpaceModelAccess => {
  if (provider.custom) return { kind: "custom", provider: provider.id };
  if (choice.source === "login" || !provider.key) return { kind: "login", provider: provider.id };
  if (choice.source === "stored") return { kind: "model", provider: provider.id, secret: { kind: "stored" } };
  if (choice.source === "env") return { kind: "model", provider: provider.id, secret: { kind: "env", name: choice.envName.trim() } };
  return { kind: "model", provider: provider.id, secret: { kind: "typed", value: choice.value.trim() } };
};

export function NewSpaceDialogFixture() {
  const scenario = newSpaceFixtureScenario(String(host.params.state ?? ""));
  const random = Math.random;
  const previousProvider = useConfigStore.getState().currentProviderId;
  const previousMobile = useUIStore.getState().isMobile;
  Math.random = () => 0;
  useConfigStore.setState({ currentProviderId: NEW_SPACE_CURRENT_PROVIDER });
  useUIStore.setState({ isMobile: scenario.mobile });
  cleanup(() => {
    Math.random = random;
    useConfigStore.setState({ currentProviderId: previousProvider });
    useUIStore.setState({ isMobile: previousMobile });
  });
  const open = signal(true);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={NEW_SPACE_FRAME}>
      <View testID="new-space-reopen" role="button" onPress={() => open.set(true)}><Text>Open dialog</Text></View>
      <NewSpaceDialog
        testID={NEW_SPACE_TEST_ID}
        open={open()}
        onOpenChange={(next) => { probe(`open:${next}`)(); open.set(next); }}
        project={NEW_SPACE_PROJECT}
        listSpacePlaces={async () => scenario.places}
        getGitStatus={async () => ({ files: scenario.files.map((path) => ({ path })) })}
        listLocalDirectory={() => Promise.reject(new Error("not listed"))}
        hostLogins={new Map()}
        providers={NEW_SPACE_PROVIDERS}
        usableHostLoginOf={usableHostLoginOf}
        defaultKeySource={defaultKeySource}
        isAccessChoiceComplete={isAccessChoiceComplete}
        modelGrantOf={modelGrantOf}
        isDomainName={(value) => DOMAIN_PATTERN.test(value)}
        resolveSpaceSetupPlan={async () => ({ commands: [], waitBeforeSending: false })}
        startSpaceCreation={async (start) => {
          const { request, access } = start;
          probe(`create:${request.name}:${request.placeId}:${request.start}:${request.network.mode}:${request.network.domains.join(",")}:${access.map((grant) => grant.provider).join(",")}`)();
        }}
      />
    </View>
  );
}

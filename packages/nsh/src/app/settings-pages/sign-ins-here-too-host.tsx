import { findIntegrationForProvider, getSignInMethods } from "@/components/sections/providers/providerAuth";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useSignInSuggestions } from "@/hooks/useSignInSuggestions";
import { useSourceControlAccountAdded } from "@/hooks/useSourceControlAccountAdded";
import { useTrackerSignIn } from "@/hooks/useTrackerSignIn";
import type { SignInAction } from "@/lib/account/signIns";
import { focusDesktopWindow } from "@/lib/desktop";
import { loadIntegrationCatalog, notifyCredentialChanged } from "@/lib/opencode/integration-catalog";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { readTrackerDescriptor } from "@/lib/trackers/registry";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { SignInsHereToo } from "../../ui/sign-ins-here-too";
import type { SignInsHereTooProps } from "../../ui/sign-ins-here-too";
import { claudeSignInLookup } from "./claude-sign-in";
import { sourceControlAccounts } from "./source-control-accounts";

const openSettingsFor = (action: SignInAction) => {
  const ui = useUIStore.getState();
  switch (action.type) {
    case "source-control": return ui.requestSettingsJump("integrations", `integrations.source-control.${action.provider}`);
    case "linear": return ui.requestSettingsJump("integrations", "integrations.linear");
    case "claude-cli": return ui.setSettingsPage("usage");
    case "opencode":
      ui.setSettingsProvidersOpenRequested(action.integrationId);
      return ui.setSettingsPage("providers");
  }
};

const prepareOpenCodeSignIn: NonNullable<SignInsHereTooProps["prepareOpenCodeSignIn"]> = async ({ integrationId, methodId }) => {
  const { integrations } = await loadIntegrationCatalog();
  const integration = findIntegrationForProvider(integrations, integrationId);
  if (!integration) return undefined;
  const methods = getSignInMethods(integration);
  const matching = methods.filter((method) => method.id === methodId);
  return { integrationId: integration.id, methods: matching.length > 0 ? matching : methods };
};

export function SignInsHereTooHost(props: { testID?: string }) {
  const suggestions = useHook(() => useSignInSuggestions());
  const trackerSignIn = useHook(() => useTrackerSignIn());
  const providers = select(useSourceControlProviderRegistry, (state) => state.byId);
  const registryStatus = select(useSourceControlProviderRegistry, (state) => state.status);
  const accounts = sourceControlAccounts();
  const startTrackerSignIn = (): SignInsHereTooProps["startTrackerSignIn"] => {
    const trackers = getRegisteredRuntimeAPIs()?.trackers;
    if (!trackers) return undefined;
    return (onEnd) => {
      const { start, stop } = trackerSignIn();
      start(trackers, "linear", onEnd);
      return stop;
    };
  };
  return (
    <SignInsHereToo
      testID={props.testID}
      logins={suggestions().logins}
      refresh={() => suggestions().refresh()}
      providerDescriptor={(provider) => providers().get(provider)}
      providerRegistryStatus={registryStatus()}
      sourceControlAccounts={accounts}
      refreshSourceControl={(sourceControl) => {
        void useSourceControlProviderRegistry.getState().refresh(sourceControl);
        void useSourceControlAuthStore.getState().refreshInstances(sourceControl);
      }}
      followAccountAdded={(identity, onDone) => { useHook(() => useSourceControlAccountAdded(identity(), onDone)); }}
      trackerName={readTrackerDescriptor("linear").name}
      startTrackerSignIn={startTrackerSignIn()}
      focusDesktopWindow={() => void focusDesktopWindow()}
      prepareOpenCodeSignIn={prepareOpenCodeSignIn}
      notifyCredentialChanged={notifyCredentialChanged}
      claudeLookup={() => claudeSignInLookup(() => true)}
      onOpenSettings={openSettingsFor}
    />
  );
}

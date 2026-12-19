import { computed } from "nsh";

import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { getWebSearchScopeKey, useWebSearchStore } from "@/stores/useWebSearchStore";

import { select } from "../../state/bind";
import { WebSearchPage } from "../../ui/web-search-page";
import type { WebSearchHost } from "../../ui/web-search-page";
import { MachineCredentialLock } from "../../ui/settings-machine-target";
import { settingsTargetHost } from "./settings-target";

const webSearchHost: WebSearchHost = {
  load: () => useWebSearchStore.getState().load(),
  setSelection: (selection) => useWebSearchStore.getState().setSelection(selection),
  saveKey: (providerId, input) => useWebSearchStore.getState().saveKey(providerId, input),
  removeKey: (providerId) => useWebSearchStore.getState().removeKey(providerId),
};

export function WebSearchPageHost(props: { testID?: string }) {
  const target = settingsTargetHost("opencode");
  const machineLock = MachineCredentialLock();
  const scope = computed(() => {
    target.target();
    return getWebSearchScopeKey();
  });
  const state = select(useWebSearchStore, (store) => store.state);
  const enterpriseMode = computed(() => useEnterpriseMode());
  return (
    <WebSearchPage
      testID={props.testID}
      scope={scope()}
      state={state()}
      host={webSearchHost}
      enterpriseMode={enterpriseMode()}
      machineLock={machineLock()}
      projectSelector={target.projectSelector()}
    />
  );
}

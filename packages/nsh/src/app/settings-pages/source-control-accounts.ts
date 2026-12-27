import * as SourceControlProviderSettings from "@/components/sections/openchamber/sourceControlProviderSettings";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import { select } from "../../state/bind";
import type { SourceControlProviderCardProps } from "../../ui/source-control-provider-card";

export type SourceControlAccounts = Omit<SourceControlProviderCardProps, "descriptor" | "testID">;

export function sourceControlAccounts(): SourceControlAccounts {
  const identities = select(useSourceControlAuthStore, (state) => state.identities);
  const authEntries = select(useSourceControlAuthStore, (state) => state.entries);
  const providers = select(useSourceControlProviderRegistry, (state) => state.byId);
  const store = useSourceControlAuthStore.getState();
  return {
    get identities() {
      return identities();
    },
    authEntryOf: (identity) => authEntries()[getSourceControlAuthKey(identity)],
    refreshInstances: store.refreshInstances,
    refreshStatus: store.refreshStatus,
    setStatus: store.setStatus,
    identitiesError: () => useSourceControlAuthStore.getState().identitiesError,
    providerLabel: (id) => providers().get(id)?.label ?? unknownProviderDescriptor(id).label,
    sourceControlProviderSettings: SourceControlProviderSettings,
  };
}

import { signal } from "nsh";
import * as React from "react";

import { getDirectoryPickerLabelKey } from "@/components/session/directoryExplorerLabels";
import { useOpenCodeProjects } from "@/components/session/project-import/useOpenCodeProjects";
import { formatProjectLabel } from "@/components/session/sidebar/utils";
import { useExistingRepositorySummary } from "@/components/session/useExistingRepositorySummary";
import { useGitOperationRecovery } from "@/components/views/git/useGitOperationRecovery";
import { useFileSystemAccess } from "@/hooks/useFileSystemAccess";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { GitOperationResultError, runGitClone } from "@/lib/boundGitNetworkOperation";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { applyIdentityToRepository, identityApplicability } from "@/lib/source-control/applyIdentity";
import { PendingGitOperationError } from "@/lib/source-control/git-operation-recovery";
import { formatDirectoryName, formatPathForDisplay } from "@/lib/utils";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { useConnectedAccountIds, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";

import { translate } from "../../lib/i18n";
import { filesystemHome } from "../../sources/filesystem-home";
import { useHook } from "../../state/hooks/use-hook";
import { liveProps } from "../live-props";
import { DirectoryExplorerDialog } from "../../ui/directory-explorer-dialog";
import type { DirectoryExplorerProbe, RunGitClone } from "../../ui/directory-explorer-dialog";
import { useMobileAppActions } from "../../ui/mobile-app-scope";

export type DirectoryExplorerHostProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProjectAdded?: (project: { id: string; path: string }) => void;
  isMobile?: boolean;
  testID?: string;
};

const NO_PROBE: DirectoryExplorerProbe = { directory: "", repository: false, clone: false };

function loadGitIdentities(): void {
  const identities = useGitIdentitiesStore.getState();
  void identities.loadProfiles();
  void identities.loadGlobalIdentity();
  void identities.loadDefaultGitIdentityId();
}

function useExplorerSources(open: boolean, pickerOnly: boolean, probe: DirectoryExplorerProbe) {
  const { git, sourceControl, runtime } = useRuntimeAPIs();
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const openCodeProjects = useOpenCodeProjects(open && !runtime.isVSCode && !pickerOnly, runtimeKey);
  const existingRepository = useExistingRepositorySummary(probe.directory, { sourceControl, git }, open && probe.repository);
  const cloneRecovery = useGitOperationRecovery(open && probe.clone ? "clone" : null, git, sourceControl, { kind: "clone" });
  const fileSystemAccess = useFileSystemAccess();
  const connectedAccountIds = useConnectedAccountIds();
  const sourceControlIdentities = useSourceControlAuthStore((state) => state.identities);
  const refreshAll = useSourceControlAuthStore((state) => state.refreshAll);
  const profiles = useGitIdentitiesStore((state) => state.profiles);
  const globalIdentity = useGitIdentitiesStore((state) => state.globalIdentity);
  const defaultGitIdentityId = useGitIdentitiesStore((state) => state.defaultGitIdentityId);
  const isMobile = useUIStore((state) => state.isMobile);
  const gitIdentities = React.useMemo(
    () => ({ profiles, globalIdentity, defaultGitIdentityId }),
    [profiles, globalIdentity, defaultGitIdentityId],
  );
  const clone: RunGitClone = React.useCallback(async (request) => {
    try {
      return await runGitClone({ ...request, providerAccount: request.providerAccount ?? undefined, git });
    } catch (error) {
      if (error instanceof GitOperationResultError || error instanceof PendingGitOperationError) return { status: "cancelled" };
      throw error;
    }
  }, [git]);
  const bindIdentity = React.useCallback(
    (input: Parameters<typeof applyIdentityToRepository>[0]) => applyIdentityToRepository(input, { git, sourceControl }),
    [git, sourceControl],
  );
  const refreshAccounts = React.useCallback(() => void refreshAll(sourceControl), [refreshAll, sourceControl]);
  return {
    runtimeKey,
    vscodeRuntime: runtime.isVSCode,
    openCodeProjects,
    existingRepository,
    cloneRecovery,
    fileSystemAccess,
    connectedAccountIds,
    sourceControlIdentities,
    gitIdentities,
    storeIsMobile: isMobile,
    runGitClone: clone,
    applyIdentityToRepository: bindIdentity,
    refreshAccounts,
  };
}

export function DirectoryExplorerHost(props: DirectoryExplorerHostProps) {
  const probe = signal(NO_PROBE);
  const sources = liveProps(useHook(() => useExplorerSources(props.open, Boolean(props.onProjectAdded), probe())));
  const mobileAppActions = useMobileAppActions();
  return (
    <DirectoryExplorerDialog
      testID={props.testID}
      open={props.open}
      onOpenChange={props.onOpenChange}
      onProjectAdded={props.onProjectAdded}
      isMobile={props.isMobile ?? sources.storeIsMobile}
      runtimeKey={sources.runtimeKey}
      vscodeRuntime={sources.vscodeRuntime}
      homeDirectory={filesystemHome()?.home}
      openCodeProjects={sources.openCodeProjects}
      sourceControlIdentities={sources.sourceControlIdentities}
      refreshAccounts={sources.refreshAccounts}
      connectedAccountIds={sources.connectedAccountIds}
      gitIdentities={sources.gitIdentities}
      loadGitIdentities={loadGitIdentities}
      onProbeChange={probe.set}
      existingRepository={sources.existingRepository}
      identityApplicability={identityApplicability}
      applyIdentityToRepository={sources.applyIdentityToRepository}
      cloneRecovery={sources.cloneRecovery}
      runGitClone={sources.runGitClone}
      fileSystemAccess={sources.fileSystemAccess}
      mobileAppActions={mobileAppActions()}
      directoryPickerLabel={translate(getDirectoryPickerLabelKey())}
      formatPathForDisplay={formatPathForDisplay}
      formatDirectoryName={formatDirectoryName}
      formatProjectLabel={formatProjectLabel}
    />
  );
}

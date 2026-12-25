import { computed, effect, untracked } from "nsh";

import { identityTransport } from "@/lib/api/git-identity";
import type { GitIdentityProfile } from "@/lib/api/types";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import {
  accountReachesRemote,
  activeIdentityFor,
  isSshRemoteUrl,
  proposeIdentityForHost,
  remoteTraits,
  repositoryRemoteTraits,
  type RemoteTraits,
} from "@/lib/source-control/identity";

import type { CloneSelection, DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import type { ExplorerListing } from "./directory-explorer-listing";

export function createExplorerClone(folders: ExplorerListing, props: DirectoryExplorerDialogProps) {
  const {
    view, isVSCode, isAlreadyAdded, shouldCreateTarget, selectionPaths, targetPath, isCloneMode, cloneRemoteUrl, instanceSshHosts,
    availableGitIdentities, identityChoice, canAddProject, cloneRecovery,
  } = folders;

  const readsRepository = computed(() =>
    props.open && view() === "folder" && !isVSCode() && !isAlreadyAdded() && !shouldCreateTarget() && selectionPaths().length === 0,
  );
  const probedDirectory = computed(targetPath);
  const probesClone = computed(() => props.open && isCloneMode());
  effect(() => {
    const probe = { directory: probedDirectory(), repository: readsRepository(), clone: probesClone() };
    untracked(() => props.onProbeChange?.(probe));
  });
  const existingRepository = () => {
    const summary = props.existingRepository;
    return summary && readsRepository() && summary.directory === targetPath() ? summary : null;
  };
  effect(() => {
    if (existingRepository() && !isVSCode()) props.refreshAccounts?.();
  });

  const identityRemote = (): RemoteTraits | null => {
    if (isCloneMode()) return cloneRemoteUrl().trim() ? remoteTraits(cloneRemoteUrl()) : null;
    const primary = existingRepository()?.primaryRemote ?? null;
    if (!primary) return null;
    const fetchTraits = repositoryRemoteTraits(primary);
    return { ...fetchTraits, https: primary.https, ssh: primary.ssh };
  };
  const identityHost = () => identityRemote()?.host ?? null;
  const identityChoiceKey = () => `${isCloneMode() ? "clone" : "add"}:${identityHost() ?? ""}`;
  const identityApplicabilityOf = (identity: GitIdentityProfile): IdentityApplicability => {
    const remote = identityRemote();
    return remote && props.identityApplicability ? props.identityApplicability(identity, remote, instanceSshHosts()) : { applicable: true };
  };
  const proposedIdentity = () => {
    const applicable = availableGitIdentities().filter((identity) => identityApplicabilityOf(identity).applicable);
    if (!isCloneMode()) {
      return activeIdentityFor(applicable, props.gitIdentities?.globalIdentity ?? null, existingRepository()?.author ?? null, (author) => ({
        id: "local-config",
        name: author.userName,
        ...author,
        color: "info",
        icon: "user",
      }));
    }
    return proposeIdentityForHost(applicable, identityHost(), props.gitIdentities?.defaultGitIdentityId ?? null, instanceSshHosts());
  };
  const identityChosen = () => identityChoice()?.key === identityChoiceKey();
  const selectedGitIdentity = () => {
    const chosen = identityChosen() ? availableGitIdentities().find((identity) => identity.id === identityChoice()?.id) : null;
    return chosen ?? proposedIdentity();
  };
  const cloneSelection = (): CloneSelection | null => {
    const identity = selectedGitIdentity();
    if (!identity) return null;
    const url = cloneRemoteUrl();
    const https = url.trim().startsWith("https://");
    const transport = identityTransport(identity);
    if (transport === "account" && identity.account && accountReachesRemote(identity.account.instance, url)) {
      return { transportMode: "managed", credentialAccount: identity.account };
    }
    if (transport === "ssh" && identity.sshCredentialId && isSshRemoteUrl(url)) {
      return { transportMode: "managed", sshCredentialId: identity.sshCredentialId };
    }
    if (transport === "anonymous" && https) return { transportMode: "anonymous" };
    if (transport === "system") return { transportMode: "system", unverifiedConfirmed: true };
    return null;
  };

  const canSubmitClone = () =>
    canAddProject() && !cloneRecovery().blocked && cloneRemoteUrl().trim().length > 0 && Boolean(cloneSelection()) && Boolean(props.runGitClone);

  return { canSubmitClone, existingRepository, selectedGitIdentity, identityChosen, cloneSelection, identityChoiceKey, identityApplicabilityOf };
}

export type ExplorerClone = ReturnType<typeof createExplorerClone>;

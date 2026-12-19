import type { ExistingRepositorySummary } from "@/components/session/useExistingRepositorySummary";
import type { useOpenCodeProjects } from "@/components/session/project-import/useOpenCodeProjects";
import type { GitActionRecovery } from "@/components/views/git/useGitOperationRecovery";
import type { GitIdentityProfile, SourceControlIdentity } from "@/lib/api/types";
import type { runGitClone } from "@/lib/boundGitNetworkOperation";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import type { instanceSshHostsFrom, RemoteTraits } from "@/lib/source-control/identity";

type OpenCodeProject = ReturnType<typeof useOpenCodeProjects>[number];

export type CloneSelection = Parameters<typeof runGitClone>[0]["selection"];

export type CloneRecovery = {
  entry: GitActionRecovery | undefined;
  blocked: boolean;
  start: () => { onOperation: Parameters<typeof runGitClone>[0]["onOperation"]; finish: () => void } | null;
  refresh: () => Promise<void>;
  cancel: () => Promise<void>;
};

export type RunGitClone = (args: {
  remoteUrl: string;
  destinationPath: string;
  gitIdentityId: string | undefined;
  providerAccount: GitIdentityProfile["account"] | undefined;
  selection: CloneSelection;
  signal: AbortSignal;
  onOperation: Parameters<typeof runGitClone>[0]["onOperation"];
}) => Promise<Awaited<ReturnType<typeof runGitClone>>>;

export type DirectoryExplorerProbe = { directory: string; repository: boolean; clone: boolean };

export type FileSystemAccess = {
  canRequestAccess: boolean;
  requestAccess: (path: string) => Promise<{ success: boolean; path?: string; error?: string }>;
  startAccessing: (path: string) => Promise<{ success: boolean; error?: string }>;
};

export type GitIdentities = {
  profiles: GitIdentityProfile[];
  globalIdentity: GitIdentityProfile | null;
  defaultGitIdentityId: string | null;
};

export type DirectoryExplorerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProjectAdded?: (project: { id: string; path: string }) => void;
  homeDirectory?: string;
  runtimeKey?: string;
  resolveFilesystemHome?: () => Promise<string | null>;
  isMobile?: boolean;
  vscodeRuntime?: boolean;
  openCodeProjects?: readonly OpenCodeProject[];
  sourceControlIdentities?: readonly SourceControlIdentity[];
  refreshAccounts?: () => void;
  connectedAccountIds?: (identity: SourceControlIdentity) => string[] | null;
  gitIdentities?: GitIdentities;
  loadGitIdentities?: () => void;
  onProbeChange?: (probe: DirectoryExplorerProbe) => void;
  existingRepository?: ExistingRepositorySummary | null;
  identityApplicability?: (identity: GitIdentityProfile, remote: RemoteTraits, instanceSshHosts: ReturnType<typeof instanceSshHostsFrom>) => IdentityApplicability;
  applyIdentityToRepository?: (args: { directory: string; remoteName: string | null; identity: GitIdentityProfile }) => Promise<{ status: string; reason?: string }>;
  cloneRecovery?: CloneRecovery;
  runGitClone?: RunGitClone;
  fileSystemAccess?: FileSystemAccess;
  mobileAppActions?: { openChanges: () => void } | null;
  directoryPickerLabel?: string;
  submitModifierLabel?: string;
  compareDirectoryNames?: (left: string, right: string) => number;
  formatPathForDisplay?: (path: string, home: string) => string;
  formatDirectoryName?: (path: string, home: string) => string;
  formatProjectLabel?: (label: string) => string;
  testID?: string;
};

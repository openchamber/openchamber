import type { ComposerReferenceHandoff } from "@/components/chat/composer/pendingComposerReferences";
import type { ReferencePickerSelection } from "@/components/references/referencePickerItems";
import type { RememberedMergeMethod } from "@/components/views/git/mergeMethodPreference";
import type { RepositoryChangeRequestReference, RepositoryReference, SourceControlAPI } from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

export type WritePhase = "merge" | "branch" | "confirm";
export type SourceBoardSourceControl = Pick<
  SourceControlAPI,
  | "changeRequestMerge"
  | "changeRequestUpdateBranch"
  | "changeRequestRebase"
  | "changeRequestSetState"
  | "issueSetState"
  | "discussionSetState"
  | "changeRequestDraft"
  | "changeRequestReady"
>;
export type SourceBoardRuntime = {
  sourceControl?: SourceBoardSourceControl;
  descriptor?: (provider: string | null | undefined) => SourceControlProviderDescriptor;
  notify?: {
    success: (title: string) => void;
    message: (title: string, description?: string) => void;
    error: (title: string, description?: string) => void;
  };
  newMutationKey?: () => string;
  forgetLabelWrite?: (reference: RepositoryReference) => void;
  claimWrite?: (pull: RepositoryChangeRequestReference, phase: WritePhase, from?: WritePhase) => boolean;
  releaseWrite?: (pull: RepositoryChangeRequestReference) => void;
  readMergeMethod?: () => RememberedMergeMethod;
  rememberMergeMethod?: (method: RememberedMergeMethod) => void;
  celebrate?: (volleys: number) => void;
  attachToComposer?: (selection: ReferencePickerSelection, target: ComposerReferenceHandoff) => void;
};
export const descriptorOf = (runtime: SourceBoardRuntime | undefined, provider: string | null | undefined) =>
  runtime?.descriptor?.(provider) ?? unknownProviderDescriptor(provider ?? "");

export const mutationKey = (runtime: SourceBoardRuntime | undefined) => runtime?.newMutationKey?.() ?? `nsh-${Date.now()}`;

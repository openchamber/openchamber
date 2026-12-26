import { computed, Text, View } from "nsh";

import { canChangeReferenceBase } from "@/components/references/referenceBaseChange";
import type { RepositoryChangeRequestReference, SourceControlReadContext } from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { Icon } from "./icon";
import { SourceBoardBase } from "./source-board-meta-editors";
import type { SourceBoardBaseProps } from "./source-board-meta-editors";
import { t } from "../lib/i18n";

export type ReferenceBranchRowProps = {
  reference: RepositoryChangeRequestReference;
  branchHeads: boolean;
  directory: string | null;
  branchWriteAccess?: boolean;
  onChanged?: () => Promise<void>;
  descriptor?: SourceControlProviderDescriptor;
  readContext?: SourceControlReadContext | "missing" | null;
  baseWrites?: Pick<SourceBoardBaseProps, "sourceControl" | "write" | "claimWrite" | "releaseWrite" | "newMutationKey">;
  isMobile?: boolean;
  testID?: string;
};

export function ReferenceBranchRow(props: ReferenceBranchRowProps) {
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const descriptor = computed(() => props.descriptor ?? unknownProviderDescriptor(props.reference.provider));
  const editors = computed(() => {
    const reference = props.reference;
    const readContext = props.readContext ?? null;
    const context = readContext && readContext !== "missing" ? readContext : null;
    const onChanged = props.onChanged;
    const canChange = canChangeReferenceBase({
      linked: reference.linked === true,
      branchWriteAccess: props.branchWriteAccess,
      baseChange: descriptor().features.baseChange,
      hasContext: context !== null,
      hasOnChanged: onChanged !== undefined,
    });
    if (!canChange || !context || !onChanged) return [];
    const key = JSON.stringify([
      context.provider, context.instance, context.directory, context.accountId,
      context.repositoryId, context.primaryRemote, context.bindingRevision,
      reference.sourceRepo.owner, reference.sourceRepo.repo, reference.number,
    ]);
    return [{ key, reference, context, onChanged }];
  });
  return (
      <>
        <Text testID={partID("label")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.branch")}</Text>
        <View testID={partID("value")} class="min-w-0 flex-1 flex-row">
          <View class="min-w-0 max-w-full flex-row items-center gap-1.5">
            {props.branchHeads ? (
              <View testID={partID("heads")} class="min-w-0 max-w-full flex-row items-center gap-1">
                 <Text testID={partID("head")} class="min-w-0 shrink truncate font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.reference.head}</Text>
                <Icon name="arrow-right" class="size-3 shrink-0 text-muted-foreground" />
                 <Text testID={partID("base")} class="min-w-0 shrink truncate font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.reference.base}</Text>
              </View>
            ) : (
               <Text testID={partID("base")} class="min-w-0 truncate font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.reference.base}</Text>
            )}
             <Each of={editors()} key={(editor) => editor.key}>{(editor) => (
               <SourceBoardBase
                 testID={partID("change-base")} pull={editor().reference} context={editor().context} onChanged={editor().onChanged}
                 sheet={props.isMobile ?? false} descriptor={descriptor()}
                 sourceControl={props.baseWrites?.sourceControl} write={props.baseWrites?.write}
                 claimWrite={props.baseWrites?.claimWrite} releaseWrite={props.baseWrites?.releaseWrite}
                 newMutationKey={props.baseWrites?.newMutationKey}
               />
             )}</Each>
          </View>
        </View>
      </>
  );
}

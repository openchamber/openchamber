import { Text, View } from "nsh";

import type { AcrossExclusion } from "@/components/references/acrossRepositories";
import { repositoryLabel } from "@/lib/nestedRepositories";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuLabel } from "./dropdown-menu/dropdown-menu";

export type SourceBoardAcrossNoteProps = {
  leftOut: readonly AcrossExclusion[];
  root: string;
  askedProvider: string | null;
  providerLabels?: ReadonlyMap<string, string>;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
};

export function SourceBoardAcrossNote(props: SourceBoardAcrossNoteProps) {
  const providerLabel = (id: string) => props.providerLabels?.get(id) ?? unknownProviderDescriptor(id).label;
  const reason = (exclusion: AcrossExclusion) => {
    const provider = () => (props.askedProvider ? providerLabel(props.askedProvider) : "");
    switch (exclusion.reason) {
      case "unsupportedProvider":
        return t("sourceBoard.across.reason.unsupportedProvider", { provider: providerLabel(exclusion.provider) });
      case "missing":
      case "no-repo":
        return t("sourceBoard.across.reason.noRepo", { provider: provider() });
      case "disconnected":
        return t("sourceBoard.across.reason.disconnected", { provider: provider() });
      case "invalid-context":
        return t("sourceBoard.across.reason.invalidAccount", { provider: provider() });
      case "error":
        return t("sourceBoard.across.reason.error");
    }
  };

  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return () => props.leftOut.length > 0 ? (
    <DropdownMenu
      defaultOpen={props.defaultOpen}
      onOpenChange={props.onOpenChange}
      align="start"
      contentClass="w-72"
      trigger={
        <Button
          testID={props.testID}
          size="xs"
          variant="ghost"
          class="mx-1.5 mt-1 w-fit text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
          label={props.leftOut.length === 1
            ? t("sourceBoard.across.note.one")
            : t("sourceBoard.across.note.other", { count: props.leftOut.length })}
        />
      }
    >
      <DropdownMenuLabel testID={part("label")} label={t("sourceBoard.across.note.label")} />
      {props.leftOut.map((exclusion, index) => (
        <View testID={part(`row-${index}`)} class="flex-col px-2 py-1.5">
          <Text testID={part(`row-${index}-name`)} class="truncate text-[13.5px] leading-[20px]">
            {repositoryLabel(exclusion.directory, props.root)}
          </Text>
          <Text testID={part(`row-${index}-reason`)} class="text-[12px] leading-[17px] text-muted-foreground">
            {reason(exclusion)}
          </Text>
        </View>
      ))}
    </DropdownMenu>
  ) : null;
}

import { Scroll, Text, View } from "nsh";
import type {
  ContributorDestinationCandidate,
  getContributorDestinationLabelKey,
} from "@/components/views/git/contributorDestination";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";

export type ContributorDestinationDialogProps = {
  candidates: ContributorDestinationCandidate[] | null;
  onSelect: (name: string | null) => void;
  getContributorDestinationLabelKey?: typeof getContributorDestinationLabelKey;
  testID?: string;
};

export function ContributorDestinationDialog(props: ContributorDestinationDialogProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const cancel = () => props.onSelect(null);
  const label = (classification: ContributorDestinationCandidate["classification"]) =>
    t(props.getContributorDestinationLabelKey?.(classification) ?? `gitView.contributor.destination.${classification}`);

  return (
    <Dialog open={props.candidates !== null} onOpenChange={(open) => { if (!open) cancel(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-sm"
        ownPadding
        layerStyle={{ direction: direction() }}
      >
        <Scroll class="min-h-0 shrink" contentClass={dialogSheetSurface() ? "gap-4 p-4" : "gap-4 p-5"}>
          <DialogHeader>
            <DialogTitle testID={id("title")}>{t("gitView.publish.title")}</DialogTitle>
            <DialogDescription testID={id("description")}>{t("gitView.contributor.chooseDestination")}</DialogDescription>
          </DialogHeader>
          <View class="gap-2">
            {props.candidates?.map(({ remote, classification }, index) => (
              <Button
                testID={id(`remote-${index}`)}
                size="sm"
                variant="outline"
                accessibilityLabel={`${remote.name} ${label(classification)}`}
                onPress={() => props.onSelect(remote.name)}
              >
                <View class="min-w-0 flex-1 flex-row items-center justify-between gap-3">
                  <Text testID={id(`remote-${index}-name`)} class="min-w-0 shrink truncate">{remote.name}</Text>
                  <Text testID={id(`remote-${index}-classification`)} class="shrink-0 text-[12.5px] leading-[18px] text-muted-foreground">
                    {label(classification)}
                  </Text>
                </View>
              </Button>
            ))}
          </View>
          <DialogFooter>
            <Button testID={id("cancel")} size="sm" variant="ghost" onPress={cancel} label={t("gitView.common.cancel")} />
          </DialogFooter>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}

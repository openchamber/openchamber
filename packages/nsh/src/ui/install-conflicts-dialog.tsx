import { effect, Scroll, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Select } from "./select";

export type SkillConflict = {
  skillName: string;
  scope: "user" | "project";
  source?: "opencode" | "agents";
};

export type ConflictDecision = "skip" | "overwrite";

export type InstallConflictsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: SkillConflict[];
  onConfirm: (decisions: Record<string, ConflictDecision>) => void;
  testID?: string;
};

const decisionLabel = (decision: ConflictDecision) => decision === "overwrite"
  ? t("settings.skills.catalog.conflicts.decision.overwrite")
  : t("settings.skills.catalog.conflicts.decision.skip");

export function InstallConflictsDialog(props: InstallConflictsDialogProps) {
  const decisions = signal<Record<string, ConflictDecision>>({});
  const setAll = (choice: ConflictDecision) => {
    decisions.set(Object.fromEntries(props.conflicts.map(({ skillName }) => [skillName, choice])));
  };
  effect(() => {
    if (props.open) setAll("skip");
  });

  const canConfirm = () => props.conflicts.length > 0
    && props.conflicts.every(({ skillName }) => Object.hasOwn(decisions(), skillName));
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const dismiss = () => props.onOpenChange(false);
  const options = () => [
    { value: "skip", title: decisionLabel("skip") },
    { value: "overwrite", title: decisionLabel("overwrite") },
  ];

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent ownScroll testID={props.testID} backdropTestID={id("backdrop")} class="max-w-2xl">
        <Scroll class="min-h-0 shrink" contentClass="gap-4">
          <DialogHeader>
            <DialogTitle testID={id("title")}>{t("settings.skills.catalog.conflicts.title")}</DialogTitle>
            <DialogDescription testID={id("description")}>{t("settings.skills.catalog.conflicts.description")}</DialogDescription>
          </DialogHeader>

          <View class="gap-3">
            <View class="flex-row items-center justify-between gap-2">
              <Text testID={id("count")} class="shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {t("settings.skills.catalog.conflicts.count", { count: props.conflicts.length })}
              </Text>
              <View class="flex-row shrink-0 items-center gap-2">
                <Button
                  testID={id("skip-all")}
                  variant="outline"
                  size="xs"
                  class="font-normal"
                  onPress={() => setAll("skip")}
                  label={t("settings.skills.catalog.conflicts.actions.skipAll")}
                />
                <Button
                  testID={id("overwrite-all")}
                  variant="outline"
                  size="xs"
                  class="font-normal"
                  onPress={() => setAll("overwrite")}
                  label={t("settings.skills.catalog.conflicts.actions.overwriteAll")}
                />
              </View>
            </View>

            <View class="gap-2">
              <Each of={props.conflicts} key={(conflict) => conflict.skillName}>
                {(conflict, index) => {
                  const choice = () => decisions()[conflict().skillName] === "overwrite" ? "overwrite" : "skip";
                  const rowID = () => `row-${index() + 1}`;
                  return (
                    <View testID={id(rowID())} class="flex-row items-center justify-between gap-3 py-1.5">
                      <View class="min-w-0 shrink">
                        <Text testID={id(`${rowID()}-name`)} class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{conflict().skillName}</Text>
                        <Text testID={id(`${rowID()}-location`)} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                          {t("settings.skills.catalog.conflicts.installedIn", {
                            scope: conflict().scope === "project"
                              ? t("settings.skills.catalog.conflicts.scope.project")
                              : t("settings.skills.catalog.conflicts.scope.user"),
                            source: conflict().source === "agents"
                              ? t("settings.skills.catalog.conflicts.source.agents")
                              : t("settings.skills.catalog.conflicts.source.opencode"),
                          })}
                        </Text>
                      </View>
                      <Select
                        testID={id(`${rowID()}-decision`)}
                        value={choice()}
                        label={decisionLabel(choice())}
                        options={options()}
                        align="end"
                        triggerClass="w-fit"
                        popupClass="min-w-[128px]"
                        renderValue={(option) => <Text class="min-w-0 shrink whitespace-nowrap capitalize">{option?.title}</Text>}
                        onValueChange={(value) => {
                          if (value === "skip" || value === "overwrite") {
                            decisions.update((previous) => ({ ...previous, [conflict().skillName]: value }));
                          }
                        }}
                      />
                    </View>
                  );
                }}
              </Each>
            </View>
          </View>

          <DialogFooter>
            <Button testID={id("cancel")} size="sm" variant="ghost" onPress={dismiss} label={t("settings.common.actions.cancel")} />
            <Button
              testID={id("continue")}
              size="sm"
              onPress={() => {
                if (canConfirm()) props.onConfirm(decisions());
              }}
              disabled={!canConfirm()}
              label={t("settings.skills.catalog.conflicts.actions.continue")}
            />
          </DialogFooter>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}

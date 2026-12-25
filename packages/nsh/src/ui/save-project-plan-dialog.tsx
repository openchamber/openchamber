import { effect, platform, signal, Text, View } from "nsh";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";

export type SaveProjectPlanDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTitle: string;
  sourceText: string;
  saving?: boolean;
  onSave: (title: string) => Promise<void> | void;
  testID?: string;
};

export function SaveProjectPlanDialog(props: SaveProjectPlanDialogProps) {
  const title = signal(props.initialTitle);
  effect(() => {
    const initialTitle = props.initialTitle;
    if (props.open) title.set(initialTitle);
  });

  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const preview = () => props.sourceText.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
  const canSave = () => !props.saving && title().trim().length > 0;
  const changeOpen = (open: boolean) => {
    if (!props.saving) props.onOpenChange(open);
  };
  const save = () => {
    if (canSave()) void props.onSave(title().trim());
  };

  return (
    <Dialog open={props.open} onOpenChange={changeOpen}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-lg"
        sheet={platform.idiom === "phone"}
        closeOnEscape={!props.saving}
        closeOnBackdropPress={!props.saving}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("heading")}>{t("saveProjectPlanDialog.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{t("saveProjectPlanDialog.description")}</DialogDescription>
        </DialogHeader>

        <View class="gap-3">
          <View testID={id("title-field")}>
            <View class="h-6 justify-center">
              <Text class={`${touchType() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"} font-medium text-foreground`}>
                {t("saveProjectPlanDialog.field.title")}
              </Text>
            </View>
            <Input
              testID={id("input")}
              label={t("saveProjectPlanDialog.field.title")}
              value={title()}
              onChange={(value) => title.set(value)}
              placeholder={t("saveProjectPlanDialog.field.titlePlaceholder")}
              autoFocus
              disabled={props.saving}
            />
          </View>

          <View testID={id("preview-field")}>
            <View class="h-6 justify-center">
              <Text class={`${touchType() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"} font-medium text-foreground`}>
                {t("saveProjectPlanDialog.field.contentPreview")}
              </Text>
            </View>
            <ScrollableOverlay
              frameTestID={id("preview-frame")}
              testID={id("preview")}
              outerClass="max-h-40 rounded-[9px] border border-oc-edge bg-surface-subtle"
              class="max-h-[158px]"
              contentClass="px-3 py-2"
              fillContainer={false}
            >
              {preview() ? (
                <View selectable>
                  <Text class={`select-text text-foreground ${touchType() ? "text-[16px] leading-[23px]" : "text-[12.5px] leading-[18px]"}`}>{preview()}</Text>
                </View>
              ) : null}
            </ScrollableOverlay>
          </View>
        </View>

        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            class={FOCUS_FILL}
            variant="outline"
            onPress={() => changeOpen(false)}
            disabled={props.saving}
            label={t("saveProjectPlanDialog.actions.cancel")}
          />
          <Button
            testID={id("save")}
            class={FOCUS_FILL}
            onPress={save}
            disabled={!canSave()}
            label={t(props.saving ? "saveProjectPlanDialog.actions.saving" : "saveProjectPlanDialog.actions.save")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

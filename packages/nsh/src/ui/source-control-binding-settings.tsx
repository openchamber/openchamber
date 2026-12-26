import { computed, Scroll, untracked, View, safeAreaInsets, windowSize } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { Icon } from "./icon";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { AdditionalRemoteGrants, AuxiliaryBindingSettings } from "./repository-binding-editors";

export type RepositoryConfigurationDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directory: string;
  bottomSheet?: boolean;
  testID?: string;
};

const DIALOG_DIVIDER_CLASS = "border-t border-edge pt-4";

export function RepositoryConfigurationDialog(props: RepositoryConfigurationDialogProps) {
  const close = () => props.onOpenChange(false);
  const openSettings = () => {
    close();
    const { setSettingsPage, setSettingsDialogOpen } = useUIStore.getState();
    setSettingsPage("git");
    setSettingsDialogOpen(true);
  };
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const sheet = () => props.bottomSheet ?? dialogSheetSurface();
  const insets = safeAreaInsets();
  const top = () => sheet() ? Math.max(12, insets().top) : 16;
  const maxHeight = () => Math.min(
    windowSize().height * 0.85,
    windowSize().height - top() - (sheet() ? 0 : 16),
  );
  const body = () => (
    <View class={`relative min-w-0 gap-4 ${sheet() ? "p-4" : "p-5"}`}
      style={{ paddingBottom: sheet() ? 16 + insets().bottom : 20 }}
    >
      <DialogHeader testID={part("header")}>
        <DialogTitle testID={part("title")}>{t("gitView.context.configure")}</DialogTitle>
        <DialogDescription testID={part("description")}>{t("gitView.context.description")}</DialogDescription>
      </DialogHeader>
      <AdditionalRemoteGrants directory={props.directory} className={DIALOG_DIVIDER_CLASS} />
      <AuxiliaryBindingSettings directory={props.directory} className={DIALOG_DIVIDER_CLASS} />
      <DialogFooter testID={part("footer")} class={DIALOG_DIVIDER_CLASS}>
        <Button
          testID={part("settings")}
          size="sm"
          variant="ghost"
          class="focus-visible:bg-btn-ghost-bg-hover"
          label={t("gitView.context.settings")}
          onPress={openSettings}
        />
        <Button
          testID={part("close")}
          size="sm"
          variant="outline"
          class="focus-visible:bg-btn-outline-bg-hover"
          label={t("dialog.common.actions.close")}
          onPress={close}
        />
      </DialogFooter>
      <View
        testID={part("close-icon")}
        role="button"
        accessibilityLabel={t("dialog.common.actions.close")}
        class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
        onPress={close}
      >
        <Icon name="close" />
      </View>
    </View>
  );

  const open = computed(() => props.open);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {() => (open() ? untracked(() => (
        <DialogContent
          testID={props.testID}
          backdropTestID={part("backdrop")}
          showCloseButton={false}
          sheet={sheet()}
          layerStyle={{ direction: direction(), paddingTop: top() }}
          class="min-w-0 min-h-0 gap-0 overflow-hidden"
          ownPadding
        >
          <OverlayScroll
            userIntentOnly
            rtl={direction() === "rtl"}
            class="shrink"
            renderTarget={(bindings) => (
              <Scroll {...bindings} class="min-h-0 shrink" style={{ maxHeight: Math.max(0, maxHeight()) }}>
                {body()}
              </Scroll>
            )}
          />
        </DialogContent>
      )) : null)}
    </Dialog>
  );
}

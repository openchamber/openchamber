import { Scroll, Text, View, windowSize } from "nsh";

import { projectBrowsePlaces, trimTrailingSeparators } from "@/components/session/directoryExplorerStart";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { AddFolderButton } from "./directory-explorer-buttons";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import type { DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import { lastPathSegment, displayPathToAbsolutePath } from "./directory-explorer-paths";
import { createExplorerListing } from "./directory-explorer-listing";
import { createExplorerClone } from "./directory-explorer-clone";
import { createExplorerActions } from "./directory-explorer-actions";
import { part } from "./directory-explorer-model";
import { createExplorerFields } from "./directory-explorer-fields";
import { createExplorerResults } from "./directory-explorer-results";

export type * from "./directory-explorer-dialog.types";

type PlaceIcon = "home" | "folder-6" | "git-branch" | "history";

type Place = { key: string; label: string; icon: PlaceIcon; pressed: boolean; onSelect: () => void; startsGroup?: boolean };

const PLACE_ICONS = {
  home: () => <Icon name="home" class="size-4 shrink-0" />,
  "folder-6": () => <Icon name="folder-6" class="size-4 shrink-0" />,
  "git-branch": () => <Icon name="git-branch" class="size-4 shrink-0" />,
  history: () => <Icon name="history" class="size-4 shrink-0" />,
};

export function DirectoryExplorerDialog(props: DirectoryExplorerDialogProps) {
  const folders = createExplorerListing(props);
  const {
    view, isVSCode, isCloneMode, canAddProject, isConfirming, isOpenCodeView, isMobile, isOpeningFinder, canSelect, submitTarget,
    explorerRootDirectory, openCodeProjects, canRequestAccess, browseDirectoryAbsolutePath, projects,
  } = folders;

  const clone = createExplorerClone(folders, props);
  const { canSubmitClone } = clone;
  const actions = createExplorerActions(folders, clone, props);
  const { handleOpenInFinder, submitModifierLabel, submitActionLabel, finalizeSelection, selectView, handleClose } = actions;

  const fields = createExplorerFields(folders, clone, actions, props);
  const { existingRepositoryIdentity, fieldsSection } = fields;

  const results = createExplorerResults(folders, actions, props);
  const { resultsSection } = results;

  const footerHints = () => (
    <View testID={part(props.testID, "hints")} class="flex h-5 min-w-0 flex-row flex-wrap items-center gap-x-3 overflow-hidden">
      <View class="flex-row items-center gap-1">
        <Icon name="arrow-up-s" class="h-3.5 w-3.5 text-muted-foreground" />
        <Icon name="arrow-down-s" class="-ms-1 h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.navigate")}</Text>
      </View>
      <View class="flex-row items-center gap-1">
        <Icon name="corner-down-left" class="h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.open")}</Text>
      </View>
      {canSelect() ? (
        <View class="flex-row items-center gap-1">
          <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.shortcut.space")}</Text>
          <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.select")}</Text>
        </View>
      ) : null}
      <View class="flex-row items-center gap-1">
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{submitModifierLabel()}</Text>
        <Icon name="corner-down-left" class="h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.add")}</Text>
      </View>
    </View>
  );

  const submitButton = () => (
    <AddFolderButton
      testID={part(props.testID, "submit")}
      label={submitActionLabel()}
      mobile={isMobile()}
      disabled={isCloneMode() ? !canSubmitClone() : !canAddProject()}
      onPress={() => void finalizeSelection(submitTarget())}
    />
  );

  const finderButton = () =>
    canRequestAccess() && view() === "folder" ? (
      <Button
        testID={part(props.testID, "finder")}
        variant="ghost"
        size="sm"
        onPress={() => void handleOpenInFinder()}
        disabled={isConfirming() || isOpeningFinder()}
        class="shrink-0"
        label={isOpeningFinder() ? t("directoryExplorerDialog.actions.openingFinder") : props.directoryPickerLabel ?? ""}
      />
    ) : null;

  const places = (): Place[] => {
    const root = explorerRootDirectory();
    const list: Place[] = ["~/", ...projectBrowsePlaces(projects(), root)].map((place) => ({
      key: place,
      label: place === "~/" ? t("directoryExplorerDialog.browse.home") : lastPathSegment(place),
      icon: place === "~/" ? "home" : "folder-6",
      pressed:
        view() === "folder" && trimTrailingSeparators(browseDirectoryAbsolutePath()) === trimTrailingSeparators(displayPathToAbsolutePath(place, root)),
      onSelect: () => selectView("folder", place),
    }));
    if (!isVSCode()) {
      list.push({
        key: "clone",
        label: t("directoryExplorerDialog.actions.cloneRepository"),
        icon: "git-branch",
        pressed: isCloneMode(),
        onSelect: () => selectView("clone"),
        startsGroup: true,
      });
    }
    if (openCodeProjects().length > 0) {
      list.push({ key: "opencode", label: t("directoryExplorerDialog.opencode.title"), icon: "history", pressed: isOpenCodeView(), onSelect: () => selectView("opencode") });
    }
    return list;
  };

  const placeIcon = (icon: PlaceIcon) => {
    switch (icon) {
      case "home":
        return PLACE_ICONS.home();
      case "git-branch":
        return PLACE_ICONS["git-branch"]();
      case "history":
        return PLACE_ICONS.history();
      default:
        return PLACE_ICONS["folder-6"]();
    }
  };

  return isMobile() ? (
      <MobileOverlayPanel
        testID={props.testID}
        open={props.open}
        onClose={handleClose}
        title={t("directoryExplorerDialog.actions.addProject")}
        class="h-[85%] max-h-[720px]"
        scrollContent={false}
        contentMaxHeight={720}
        footer={
          <View class="flex flex-col gap-2">
            {existingRepositoryIdentity()}
            <View class="flex-row gap-2">
              {finderButton()}
              {submitButton()}
            </View>
          </View>
        }
      >
        <View class="flex min-h-0 flex-1 flex-col">
          <Scroll horizontal class="-mx-1 shrink-0" contentClass="flex-row gap-1.5 px-1 pb-2">
            {places().map((place) => (
              <Button
                testID={part(props.testID, `place-${place.key}`)}
                variant="chip"
                size="lg"
                pressed={place.pressed}
                onPress={place.onSelect}
                class="shrink-0"
                label={place.label}
              />
            ))}
          </Scroll>
          {fieldsSection()}
          {resultsSection()}
        </View>
      </MobileOverlayPanel>
    ) : (
      <Dialog open={props.open} onOpenChange={(value) => (value ? props.onOpenChange(true) : handleClose())}>
        <DialogContent
          testID={props.testID}
          autoFocus={false}
          accessibilityLabel={t("directoryExplorerDialog.actions.addProject")}
          accessibilityDescription={t("directoryExplorerDialog.description")}
          class={`h-[36rem] max-h-[${Math.round(windowSize().height * 0.8)}px] w-[45rem] max-w-full flex-row gap-0 overflow-hidden p-0`}
        >
          <View testID={part(props.testID, "places")} class="w-44 shrink-0 flex-col gap-0.5 bg-oc-tile p-2 max-sm:w-32">
            <DialogTitle class="px-2 pb-2.5 pt-1.5">{t("directoryExplorerDialog.actions.addProject")}</DialogTitle>
            <DialogDescription class="hidden">{t("directoryExplorerDialog.description")}</DialogDescription>
            {places().map((place) => (
              <View
                testID={part(props.testID, `place-${place.key}`)}
                role="button"
                accessibilityLabel={place.label}
                accessibilityState={{ pressed: place.pressed }}
                onPress={place.onSelect}
                class={`h-[1.875rem] shrink-0 flex-row items-center gap-2 rounded-lg px-2 transition-colors ${place.startsGroup ? "mt-3" : ""} ${
                  place.pressed ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {placeIcon(place.icon)}
                <Text class="min-w-0 truncate text-start text-[13.5px] leading-[20px]">{place.label}</Text>
              </View>
            ))}
          </View>
          <View class="flex min-w-0 flex-1 flex-col">
            {fieldsSection()}
            {resultsSection()}
            <View testID={part(props.testID, "footer")} class="shrink-0 flex-row items-center gap-2 py-2.5 pe-3 ps-4">
              <View class="min-w-0 flex-1">{existingRepositoryIdentity() ?? (isOpenCodeView() ? null : footerHints())}</View>
              {finderButton()}
              {submitButton()}
            </View>
          </View>
        </DialogContent>
      </Dialog>
    );
}

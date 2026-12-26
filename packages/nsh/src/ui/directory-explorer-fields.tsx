import { Text, View } from "nsh";

import { resolveBrowseQuery } from "@/components/session/directoryExplorerStart";
import type { GitIdentityProfile } from "@/lib/api/types";

import { t } from "../lib/i18n";
import type { ExplorerActions } from "./directory-explorer-actions";
import { PathFieldButton } from "./directory-explorer-buttons";
import type { ExplorerClone } from "./directory-explorer-clone";
import type { DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import type { ExplorerListing } from "./directory-explorer-listing";
import { part } from "./directory-explorer-model";
import { normalizeSeparators } from "./directory-explorer-paths";
import { IdentityDropdown } from "./git-header";
import { GitOperationStatus } from "./git-operation-status";
import { Icon } from "./icon";
import { Input, NativeInput } from "./input/input";

export function createExplorerFields(folders: ExplorerListing, clone: ExplorerClone, actions: ExplorerActions, props: DirectoryExplorerDialogProps) {
  const {
    showHidden, availableGitIdentities, identityChoice, isConfirming, view, isOpenCodeView, isMobile, isCloneMode, cloneRecovery,
    cloneRemoteUrl, query, browsedFolder, pathComposing, pathFocused, showPathPreview,
  } = folders;
  const { selectedGitIdentity, identityChoiceKey, identityApplicabilityOf, existingRepository, cloneSelection } = clone;
  const { parentDisplayPath, browseUp } = actions;

  const showHiddenToggle = () => (
    <PathFieldButton
      testID={part(props.testID, "show-hidden")}
      label={t("directoryExplorerDialog.toggle.showHidden")}
      pressed={showHidden()}
      muted={!showHidden()}
      onPress={() => showHidden.set(!showHidden())}
    >
      {showHidden() ? <Icon name="eye" class="size-4" /> : <Icon name="eye-off" class="size-4" />}
    </PathFieldButton>
  );

  const renderIdentityPicker = (triggerClass: string, iconOnly = false) =>
    availableGitIdentities().length ? (
      <IdentityDropdown
        activeProfile={selectedGitIdentity() ?? null}
        identities={availableGitIdentities()}
        onSelect={(identity: GitIdentityProfile) => identityChoice.set({ key: identityChoiceKey(), id: identity.id })}
        isApplying={isConfirming()}
        applicability={identityApplicabilityOf}
        triggerClass={triggerClass}
        iconOnly={iconOnly}
        menuAlign={iconOnly ? "end" : "start"}
      />
    ) : null;

  const existingRepositoryIdentity = () => (view() === "folder" && existingRepository() ? renderIdentityPicker("max-w-48") : null);

  const FIELD_CLASS = "h-8 flex-row items-center gap-0.5 rounded-md bg-surface-elevated px-0.5 inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] focus-within:inset-ring-[1px] focus-within:inset-ring-foreground/26 dark:focus-within:inset-ring-foreground/26";
  const FIELD_INPUT_CLASS = "min-w-0 flex-1 font-mono";

  const fieldsSection = () =>
    isOpenCodeView() ? null : (
      <View testID={part(props.testID, "fields")} class={`flex flex-col gap-1.5 pb-2 ${isMobile() ? "pt-0" : "ps-3 pe-11 pt-2"}`}>
        {isCloneMode() ? (
          <>
            <GitOperationStatus
              entry={cloneRecovery().entry}
              onRefresh={() => void cloneRecovery().refresh()}
              onCancel={() => void cloneRecovery().cancel()}
            />
            <View class={FIELD_CLASS} style={{ direction: "ltr" }}>
              <Input
                testID={part(props.testID, "clone-url")}
                size="compact"
                bare
                value={cloneRemoteUrl()}
                disabled={isConfirming()}
                onChange={(value) => cloneRemoteUrl.set(value)}
                placeholder={t("directoryExplorerDialog.clone.remoteUrlPlaceholder")}
                label={t("directoryExplorerDialog.clone.remoteUrlPlaceholder")}
                class={`${FIELD_INPUT_CLASS} px-2`}
              />
              {isMobile() ? null : renderIdentityPicker("shrink-0 gap-0.5 px-1.5", true)}
            </View>
            {isMobile() ? <View>{renderIdentityPicker("max-w-full")}</View> : null}
            {cloneRemoteUrl().trim() && selectedGitIdentity() && !cloneSelection() ? (
              <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.clone.identityMismatch")}</Text>
            ) : null}
          </>
        ) : null}
        <View class={`${FIELD_CLASS} ${isMobile() ? "border border-oc-edge" : ""}`} style={{ direction: "ltr" }}>
          <PathFieldButton
            testID={part(props.testID, "parent")}
            label={t("directoryExplorerDialog.browse.parentDirectory")}
            muted
            disabled={!parentDisplayPath() || isConfirming()}
            onPress={browseUp}
          >
            <Icon name="arrow-up" class="size-4" />
          </PathFieldButton>
          <View class="relative min-w-0 flex-1">
            <NativeInput
              testID={part(props.testID, "path")}
              autoFocus={props.open && !isMobile()}
              ref={(ref) => { folders.pathInput = ref; }}
              value={query()}
              disabled={isConfirming()}
              readonly={isConfirming()}
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="none"
              submitBehavior="submit"
              onChange={({ value }) => {
                const next = normalizeSeparators(value);
                query.set(next.includes("/") ? resolveBrowseQuery(next, browsedFolder()) : next);
              }}
              onCompositionChange={({ composing }) => pathComposing.set(composing)}
              onFocus={() => pathFocused.set(true)}
              onBlur={() => {
                pathComposing.set(false);
                pathFocused.set(false);
              }}
              placeholder={t("directoryExplorerDialog.pathInput.placeholder")}
              accessibilityLabel={t("directoryExplorerDialog.pathInput.placeholder")}
              class={`${FIELD_INPUT_CLASS} h-7 bg-transparent px-1 ${isMobile() ? "text-[16px]" : "text-[14px]"} placeholder:text-muted-foreground ${showPathPreview() ? "text-transparent" : ""}`}
            />
            {showPathPreview() ? (
              <View accessibilityElementsHidden class="pointer-events-none absolute inset-0 flex-row items-center justify-end overflow-hidden px-1">
                <Text class="min-w-full shrink-0 whitespace-nowrap font-mono text-[16px] text-foreground">{query()}</Text>
              </View>
            ) : null}
          </View>
          {showHiddenToggle()}
        </View>
      </View>
    );

  return { existingRepositoryIdentity, fieldsSection };
}

export type ExplorerFields = ReturnType<typeof createExplorerFields>;

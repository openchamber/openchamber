import { effect, keymap, Overlay, signal, Text, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import { trackedRemote } from "@/components/views/git/gitPublishTargets";
import type { GitPublishContext, GitPublishTargets } from "@/lib/boundGitNetworkOperation";
import { effectiveRepositoryBinding } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SETTINGS_FIELDS_STACK_CLASS, SETTINGS_HELPER_CLASS, SettingsControlGroup, SettingsStackedField } from "./settings-section";

export type PublishDialogProps = {
  context: GitPublishContext;
  onSelect: (targets: GitPublishTargets | null) => void;
  testID?: string;
};

const CONTROL_CLASS = "max-w-none";
const TRIGGER_CLASS = "w-full max-[1025px]:pointer-coarse:h-9";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

function RawValue(props: { value: string; placeholder: string }) {
  return (
    <Text class={`min-w-0 shrink whitespace-nowrap max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${props.value ? "text-foreground" : "text-muted-foreground"}`}>
      {props.value || props.placeholder}
    </Text>
  );
}

export function PublishDialog(props: PublishDialogProps) {
  const remotes = () => effectiveRepositoryBinding(props.context.bindingRead).remotes;
  const initialRemotes = remotes();
  const tracked = trackedRemote(initialRemotes, props.context.status.tracking ?? "");
  const pushRemote = signal(tracked?.name ?? (initialRemotes.length === 1 ? initialRemotes[0].name : ""));
  const pushBranch = signal(props.context.status.current);
  const fetchRemote = signal(tracked?.name ?? "");
  const fetchBranch = signal(tracked ? props.context.status.tracking?.slice(tracked.name.length + 1) ?? "" : "");
  const isSync = () => props.context.action === "sync";
  const remoteBranches = (name: string) => props.context.branches.all
    .filter((ref) => ref.startsWith(`remotes/${name}/`))
    .map((ref) => ref.slice(`remotes/${name}/`.length))
    .filter((ref) => ref !== "HEAD");
  const fetchBranches = () => remoteBranches(fetchRemote());
  const canSubmit = () => Boolean(pushRemote() && pushBranch().trim() && pushBranch().trim() !== "HEAD"
    && remotes().find((remote) => remote.name === pushRemote())?.mode !== "anonymous"
    && (!isSync() || (fetchRemote() && fetchBranches().includes(fetchBranch()))));
  const destinationBranches = () => remoteBranches(pushRemote());
  const suggesting = signal(false);
  const overSuggestions = signal(false);
  const highlighted = signal(-1);
  const suggestionRows = new Map<string, ViewRef | null>();
  const branchField = signal<ViewRef | null>(null);
  const branchFieldWidth = signal(0);
  const suggestions = () => {
    const typed = pushBranch().trim().toLowerCase();
    return destinationBranches().filter((branch) => branch !== pushBranch() && branch.toLowerCase().includes(typed));
  };
  const closeSuggestions = () => {
    suggesting.set(false);
    overSuggestions.set(false);
    highlighted.set(-1);
  };
  const pickSuggestion = (branch: string) => {
    pushBranch.set(branch);
    closeSuggestions();
  };
  const listOpen = () => suggesting() && suggestions().length > 0;
  const moveHighlight = (step: 1 | -1) => {
    const branches = suggestions();
    const from = highlighted() < 0 && step < 0 ? 0 : highlighted();
    highlighted.set((from + step + branches.length) % branches.length);
    suggestionRows.get(branches[highlighted()])?.reveal({ vertical: "nearest", animated: false });
  };
  effect(() => {
    if (!listOpen()) return;
    return keymap.bind({ down: () => moveHighlight(1), up: () => moveHighlight(-1) }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });
  const fetchUrl = () => remotes().find((remote) => remote.name === fetchRemote())?.fetch.displayUrl;
  const pushUrl = () => remotes().find((remote) => remote.name === pushRemote())?.push.displayUrl;

  const submit = () => {
    if (!canSubmit()) return;
    const targets: GitPublishTargets = {
      push: { remoteName: pushRemote(), ref: `refs/heads/${pushBranch().trim()}` },
    };
    if (isSync()) targets.fetch = { remoteName: fetchRemote(), ref: `refs/heads/${fetchBranch()}` };
    props.onSelect(targets);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onSelect(null);
      }}
    >
      <DialogContent testID={sub(props.testID, "popup")} class={`max-w-lg max-h-[${Math.round(windowSize().height * 0.85)}px]`} ownPadding closeOnEscape={!listOpen()}>
        <ScrollableOverlay testID={sub(props.testID, "scroll")} outerClass="min-h-0 shrink" class="min-h-0 shrink" contentClass={dialogSheetSurface() ? "gap-4 p-4" : "gap-4 p-5"} reserveScrollbar={false} fillContainer={false} disableHorizontal>
          <DialogHeader testID={sub(props.testID, "header")}>
            <DialogTitle testID={sub(props.testID, "title")}>{t(isSync() ? "gitView.publish.syncTitle" : "gitView.publish.title")}</DialogTitle>
            <DialogDescription testID={sub(props.testID, "description")}>
              {t("gitView.publish.description", { branch: props.context.status.current })}
            </DialogDescription>
          </DialogHeader>
          <View testID={sub(props.testID, "form")} class="flex-col gap-4">
            {isSync() ? (
              <SettingsControlGroup testID={sub(props.testID, "fetch")} title={t("gitView.publish.fetchSource")} contentClass={SETTINGS_FIELDS_STACK_CLASS}>
                <SettingsStackedField
                  label={t("settings.sourceControl.transport.remoteLabel")}
                  description={fetchUrl()}
                  descriptionPlacement="after"
                  controlClass={CONTROL_CLASS}
                >
                  <Select
                    testID={sub(props.testID, "fetch-remote")}
                    label={t("gitView.publish.fetchSource")}
                    options={remotes().map((remote) => ({ value: remote.name, title: remote.name }))}
                    value={fetchRemote()}
                    placeholder={t("gitView.publish.selectRemote")}
                    onValueChange={(value) => {
                      fetchRemote.set(value);
                      fetchBranch.set("");
                    }}
                    triggerClass={TRIGGER_CLASS}
                    renderValue={() => <RawValue value={fetchRemote()} placeholder={t("gitView.publish.selectRemote")} />}
                  />
                </SettingsStackedField>
                <SettingsStackedField
                  label={t("gitView.publish.sourceBranch")}
                  description={fetchRemote() && !fetchBranches().length ? t("gitView.publish.fetchFirst") : undefined}
                  descriptionPlacement="after"
                  controlClass={CONTROL_CLASS}
                >
                  <Select
                    testID={sub(props.testID, "fetch-branch")}
                    label={t("gitView.publish.sourceBranch")}
                    options={fetchBranches().map((branch) => ({ value: branch, title: branch }))}
                    value={fetchBranch()}
                    placeholder={t("gitView.publish.sourceBranch")}
                    onValueChange={(value) => fetchBranch.set(value)}
                    disabled={!fetchBranches().length}
                    triggerClass={TRIGGER_CLASS}
                    renderValue={() => <RawValue value={fetchBranch()} placeholder={t("gitView.publish.sourceBranch")} />}
                  />
                </SettingsStackedField>
              </SettingsControlGroup>
            ) : null}
            <SettingsControlGroup
              testID={sub(props.testID, "push")}
              title={t("gitView.publish.pushDestination")}
              class={isSync() ? "border-t border-oc-edge pt-4" : undefined}
              contentClass={SETTINGS_FIELDS_STACK_CLASS}
            >
              <SettingsStackedField
                label={t("settings.sourceControl.transport.remoteLabel")}
                description={pushUrl()}
                descriptionPlacement="after"
                controlClass={CONTROL_CLASS}
              >
                <Select
                  testID={sub(props.testID, "push-remote")}
                  label={t("gitView.publish.pushDestination")}
                  options={remotes().map((remote) => ({
                    value: remote.name,
                    title: remote.mode === "anonymous" ? `${remote.name} · ${t("settings.sourceControl.transport.anonymous")}` : remote.name,
                    disabled: remote.mode === "anonymous",
                  }))}
                  value={pushRemote()}
                  placeholder={t("gitView.publish.selectRemote")}
                  onValueChange={(value) => pushRemote.set(value)}
                  triggerClass={TRIGGER_CLASS}
                  renderValue={() => <RawValue value={pushRemote()} placeholder={t("gitView.publish.selectRemote")} />}
                />
              </SettingsStackedField>
              <SettingsStackedField label={t("gitView.publish.destinationBranch")} controlClass={CONTROL_CLASS}>
                <View
                  ref={(ref) => { branchField.set(ref); }}
                  onLayout={({ bounds }) => branchFieldWidth.set(bounds.size.width)}
                  class="relative w-full min-w-0 shrink"
                >
                  <Input
                    testID={sub(props.testID, "push-branch")}
                    label={t("gitView.publish.destinationBranch")}
                    class="h-8 rounded-md max-[1025px]:pointer-coarse:h-9"
                    inputClass="max-[1025px]:pointer-coarse:h-6 max-[1025px]:pointer-coarse:text-[16px]"
                    value={pushBranch()}
                    onChange={(next) => {
                      pushBranch.set(next);
                      highlighted.set(-1);
                      suggesting.set(true);
                    }}
                    onFocus={() => suggesting.set(true)}
                    onBlur={() => {
                      if (!overSuggestions()) closeSuggestions();
                    }}
                    onEscape={() => {
                      if (listOpen()) closeSuggestions();
                      else props.onSelect(null);
                    }}
                    onSubmit={() => {
                      const branch = suggesting() ? suggestions()[highlighted()] : undefined;
                      if (branch !== undefined) pickSuggestion(branch);
                      else submit();
                    }}
                  />
                  {listOpen() ? (
                    <Overlay
                      anchor={branchField()}
                      placement="bottom"
                      align="start"
                      offset={4}
                      margin={8}
                      class="z-[100]"
                      style={{ width: branchFieldWidth() }}
                    >
                      <View
                        testID={sub(props.testID, "push-branch-suggestions")}
                        role="listbox"
                        accessibilityLabel={t("gitView.publish.destinationBranch")}
                        onMouseEnter={() => overSuggestions.set(true)}
                        onMouseLeave={() => overSuggestions.set(false)}
                        class="max-h-48 w-full rounded-md bg-surface-elevated shadow-md"
                      >
                        <ScrollableOverlay outerClass="min-h-0 shrink" class="min-h-0 shrink" contentClass="p-1" reserveScrollbar={false} fillContainer={false} disableHorizontal>
                          <Each of={suggestions()}>
                            {(branch, index) => (
                              <View
                                testID={sub(props.testID, `push-branch-suggestion-${branch()}`)}
                                ref={(ref) => { suggestionRows.set(branch(), ref); }}
                                role="option"
                                accessibilityLabel={branch()}
                                accessibilityState={{ selected: highlighted() === index() }}
                                focusable={false}
                                onPress={() => pickSuggestion(branch())}
                                class={cx("shrink-0 rounded px-2 py-1 hover:bg-interactive-hover", highlighted() === index() && "bg-interactive-hover")}
                              >
                                <Text class="truncate text-[13px] leading-[18px] text-foreground" style={{ writingDirection: "ltr" }}>{branch()}</Text>
                              </View>
                            )}
                          </Each>
                        </ScrollableOverlay>
                      </View>
                    </Overlay>
                  ) : null}
                </View>
              </SettingsStackedField>
            </SettingsControlGroup>
            {!remotes().length ? (
              <Text testID={sub(props.testID, "no-grants")} accessibilityLiveRegion="polite" class={cx(SETTINGS_HELPER_CLASS, "text-status-warning")}>
                {t("gitView.publish.noGrants")}
              </Text>
            ) : null}
            <DialogFooter testID={sub(props.testID, "footer")}>
              <Button testID={sub(props.testID, "cancel")} size="sm" variant="ghost" onPress={() => props.onSelect(null)} label={t("gitView.common.cancel")} />
              <Button
                testID={sub(props.testID, "submit")}
                size="sm"
                disabled={!canSubmit()}
                onPress={submit}
                label={t(isSync() ? "gitView.sync.syncChanges" : "gitView.publish.title")}
              />
            </DialogFooter>
          </View>
        </ScrollableOverlay>
      </DialogContent>
    </Dialog>
  );
}

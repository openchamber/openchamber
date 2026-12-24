import { computed, effect, keymap, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { sanitizeBranchNameInput } from "@/components/views/git/branchName";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type WorktreeBranchDisplayProps = {
  currentBranch: string | null | undefined;
  onRename?: (oldName: string, newName: string) => Promise<void>;
  showEditButton?: boolean;
  defaultEditing?: boolean;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px] font-normal text-foreground";
const EDIT_ACTION = "size-4 shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-50";
const TOOLTIP_DELAY = 600;

export function WorktreeBranchDisplay(props: WorktreeBranchDisplayProps) {
  const draft = signal<string | null>(props.defaultEditing && props.onRename ? props.currentBranch || null : null);
  const editing = computed(() => draft() !== null);
  const saving = signal(false);
  const focused = signal(false);
  const composing = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const saveLabel = () => saving() ? t("gitView.branch.renameSaving") : t("gitView.branch.renameSave");
  const saveDisabled = () => saving() || !sanitizeBranchNameInput(draft() ?? "");

  const cancel = () => {
    focused.set(false);
    composing.set(false);
    draft.set(null);
  };

  effect(() => {
    if (focused() && !composing()) return keymap.bind("escape", cancel, { when: "always" });
  });

  const save = async (value: string) => {
    const { currentBranch, onRename } = props;
    if (!currentBranch || !onRename || saving()) return;

    const name = sanitizeBranchNameInput(value);
    if (!name) return;
    if (name === currentBranch) {
      cancel();
      return;
    }

    saving.set(true);
    try {
      await onRename(currentBranch, name);
      cancel();
    } catch {
      return;
    } finally {
      saving.set(false);
    }
  };

  return () => editing() ? (
    <View testID={props.testID} class="h-7 w-full flex-row items-center gap-2 rounded-[7px] bg-primary/12 px-2 py-1">
      <Icon name="git-branch" class="size-4 text-primary" />
      <Input
        testID={id("input")}
        role="textbox"
        accessibilityLabel={t("gitView.branch.namePlaceholder")}
        placeholder={t("gitView.branch.namePlaceholder")}
        value={draft() ?? ""}
        class={`h-5 min-w-0 flex-1 bg-transparent placeholder:text-muted-foreground ${LABEL}`}
        autoFocus
        submitBehavior="submit"
        onChange={({ value }) => draft.set(value)}
        onSubmit={({ text }) => void save(text)}
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          composing.set(false);
        }}
        onCompositionChange={({ composing: active }) => composing.set(active)}
      />
      <Tooltip content={saveLabel()} testID={id("save-tooltip")} side="bottom" sideOffset={6} delay={TOOLTIP_DELAY} triggerClass="shrink-0">
        <TooltipPressable
          testID={id("save")}
          role="button"
          accessibilityLabel={saveLabel()}
          disabled={saveDisabled()}
          class={EDIT_ACTION}
          onPress={() => void save(draft() ?? "")}
        >
          {saving() ? (
            <Icon name="loader-4" testID={id("saving-icon")} class="size-4 animate-spin" />
          ) : <Icon name="check" />}
        </TooltipPressable>
      </Tooltip>
      <Tooltip content={t("gitView.branch.renameCancel")} testID={id("cancel-tooltip")} side="bottom" sideOffset={6} delay={TOOLTIP_DELAY} triggerClass="shrink-0">
        <TooltipPressable
          testID={id("cancel")}
          role="button"
          accessibilityLabel={t("gitView.branch.renameCancel")}
          disabled={saving()}
          class={EDIT_ACTION}
          onPress={cancel}
        >
          <Icon name="close" />
        </TooltipPressable>
      </Tooltip>
    </View>
  ) : (
    <View testID={props.testID} class="h-7 w-full min-w-0 flex-row items-center gap-1.5 px-2 py-1">
      <Icon name="git-branch" class="size-4 text-primary" />
      <View class="min-w-0 max-w-full shrink flex-row items-center gap-1">
        <Text class={`min-w-0 shrink truncate ${LABEL}`}>{props.currentBranch || t("gitView.branch.detachedHead")}</Text>
        {(props.showEditButton ?? true) && props.onRename && props.currentBranch ? (
          <Tooltip content={t("gitView.branch.renameTitle")} testID={id("edit-tooltip")} side="bottom" sideOffset={6} delay={TOOLTIP_DELAY} triggerClass="shrink-0">
            <Button
              testID={id("edit")}
              variant="ghost"
              size="sm"
              class="h-7 w-7 shrink-0 p-0"
              accessibilityLabel={t("gitView.branch.renameTitle")}
              onPress={() => {
                if (props.currentBranch && props.onRename) draft.set(props.currentBranch);
              }}
            >
              <Icon name="edit" />
            </Button>
          </Tooltip>
        ) : null}
      </View>
    </View>
  );
}

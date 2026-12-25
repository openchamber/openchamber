import { computed, effect, signal, Text, untracked, View, windowSize } from "nsh";

import { uniqueSnippetName } from "@/lib/snippetNames";
import type { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";
import type { Snippet } from "@/types/snippet";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";
import { toast } from "./toast";

type SnippetState = ReturnType<ReturnType<typeof getSettingsSnippetsStore>["getState"]>;
export type SnippetsSidebarHost = Pick<SnippetState, "setSelectedSnippet" | "setSnippetDraft" | "deleteSnippet" | "loadSnippets">;

export type SnippetsSidebarProps = {
  onItemSelect?: () => void;
  snippets?: readonly Snippet[];
  selectedSnippetName?: string | null;
  hasUnsavedChanges?: boolean;
  host?: SnippetsSidebarHost;
  projectSelector?: SettingsProjectSelectorProps;
  finePointer?: boolean;
  hoverCapable?: boolean;
  testID?: string;
};

type RowProps = {
  snippet: Snippet;
  selected: boolean;
  contextOpen: boolean;
  moreOpen: boolean;
  onContextOpen: (open: boolean) => void;
  onMoreOpen: (open: boolean) => void;
  onSelect: () => void;
  onDelete: () => void;
  finePointer?: boolean;
  hoverCapable?: boolean;
  testID?: string;
};

const EMPTY_SNIPPETS: readonly Snippet[] = [];
const SCOPES = ["project", "global"] as const;
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

function SnippetRow(props: RowProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const hideMoreAtRest = () => props.hoverCapable && windowSize().width >= 768;
  const chooseDelete = () => {
    props.onContextOpen(false);
    props.onMoreOpen(false);
    props.onDelete();
  };
  return <ContextMenu open={props.contextOpen} onOpenChange={props.onContextOpen} triggerTestID={part("context")} popupClass="w-fit min-w-20"
    trigger={<View class={cx("group relative flex-row items-center rounded-md px-1.5 py-1 select-none transition-all duration-200", props.selected ? "bg-interactive-selection" : "hover:bg-interactive-hover")}>
      <View testID={props.testID} role="button" accessibilityState={{ selected: props.selected }} onPress={props.onSelect}
        class="min-w-0 flex-1 flex-col gap-0 rounded-sm text-start focus-visible:ring-2 focus-visible:ring-ring">
        <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-foreground">#{props.snippet.name}</Text>
        <Text class="truncate text-[12px] leading-tight max-[1025px]:pointer-coarse:text-[16px] text-muted-foreground">{props.snippet.description || props.snippet.content.replace(/\s+/g, " ").slice(0, 80)}</Text>
      </View>
      {props.finePointer ? null : <DropdownMenu open={props.moreOpen} onOpenChange={props.onMoreOpen} align="end" contentClass="w-fit min-w-20"
        trigger={<Button testID={part("more")} size="sm" variant="ghost" accessibilityLabel={t("settings.snippets.sidebar.actions.more", { name: props.snippet.name })}
          class={cx("h-6 w-6 shrink-0 -me-1 px-0 transition-opacity", hideMoreAtRest() && !props.moreOpen && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}>
          <Icon name="more" class="size-4" />
        </Button>}>
        <DropdownMenuItem testID={part("more-delete")} label={t("settings.common.actions.delete")} icon="delete-bin" variant="destructive" onSelect={chooseDelete} />
      </DropdownMenu>}
    </View>}>
    <ContextMenuItem testID={part("context-delete")} label={t("settings.common.actions.delete")} icon="delete-bin" variant="destructive" onSelect={chooseDelete} />
  </ContextMenu>;
}

export function SnippetsSidebar(props: SnippetsSidebarProps) {
  const confirm = signal<Snippet | null>(null);
  const more = signal<string | null>(null);
  const context = signal<string | null>(null);
  const pending = signal<(() => void) | null>(null);
  const deleting = signal(false);
  const snippets = () => props.snippets ?? EMPTY_SNIPPETS;
  const groups = computed(() => {
    const sorted = [...snippets()].sort((a, b) => a.name.localeCompare(b.name));
    return SCOPES.map((scope) => ({ scope, snippets: sorted.filter((snippet) => snippet.source === scope) })).filter((group) => group.snippets.length > 0);
  });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const change = (open: () => void) => {
    if (props.hasUnsavedChanges) pending.set(open);
    else open();
  };
  const create = () => change(() => {
    const name = uniqueSnippetName("new-snippet", [...snippets()]);
    props.host?.setSnippetDraft({ name, scope: "global" });
    props.host?.setSelectedSnippet(name);
    props.onItemSelect?.();
  });
  const select = (name: string) => {
    if (name === props.selectedSnippetName) {
      props.onItemSelect?.();
      return;
    }
    change(() => {
      props.host?.setSnippetDraft(null);
      props.host?.setSelectedSnippet(name);
      props.onItemSelect?.();
    });
  };
  const discard = () => {
    const next = pending();
    pending.set(null);
    next?.();
  };
  const remove = async () => {
    const current = confirm();
    const host = props.host;
    if (!current || !host || deleting()) return;
    deleting.set(true);
    const success = await host.deleteSnippet(current.name).catch(() => false);
    if (props.host !== host) return;
    deleting.set(false);
    if (confirm() !== current) return;
    if (success) {
      toast.success(t("settings.snippets.sidebar.toast.deleted"));
      confirm.set(null);
    } else toast.error(t("settings.snippets.sidebar.toast.deleteFailed"));
  };
  effect(() => {
    const host = props.host;
    untracked(() => {
      confirm.set(null);
      pending.set(null);
      more.set(null);
      context.set(null);
      deleting.set(false);
      void host?.loadSnippets().catch(() => {});
    });
  });

  return <View testID={props.testID} class="h-full flex-col bg-background">
    <View class="border-b border-border px-3 pt-4 pb-3">
      <Text role="header" accessibilityLevel={2} class={`${SETTINGS_SECTION_TITLE_CLASS} mb-3`}>{t("settings.snippets.sidebar.title")}</Text>
      <SettingsProjectSelector {...props.projectSelector} className="mb-3" />
      <View class="flex-row items-center justify-between gap-2">
        <Text class={META}>{t("settings.snippets.sidebar.total", { count: snippets().length })}</Text>
        <Button testID={part("create")} size="sm" variant="ghost" class="h-7 w-7 px-0 -my-1 text-muted-foreground" accessibilityLabel={t("settings.snippets.sidebar.actions.create")} onPress={create}>
          <Icon name="add" class="size-4" />
        </Button>
      </View>
    </View>
    <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="gap-3 px-3 py-2">
      {groups().map((group) => <View testID={part(group.scope)} class="gap-1">
        <Text class="px-1.5 pt-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-[color:color-mix(in_oklab,var(--foreground)_75%,var(--muted-foreground))]">{t(group.scope === "project" ? "settings.common.scope.project" : "settings.common.scope.global")}</Text>
        {group.snippets.map((snippet) => {
          const id = `${snippet.source}-${snippet.name}`;
          return <SnippetRow snippet={snippet} selected={snippet.name === props.selectedSnippetName} contextOpen={context() === id} moreOpen={more() === id}
            finePointer={props.finePointer} hoverCapable={props.hoverCapable} testID={part(id)} onSelect={() => select(snippet.name)} onDelete={() => confirm.set(snippet)}
            onContextOpen={(open) => { if (open) more.set(null); context.set(open ? id : null); }}
            onMoreOpen={(open) => { if (open) context.set(null); more.set(open ? id : null); }} />;
        })}
      </View>)}
    </ScrollableOverlay>
    <Dialog open={pending() !== null} onOpenChange={(open) => { if (!open) pending.set(null); }}>
      <DialogContent testID={part("discard-dialog")} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.snippets.sidebar.dialog.discardTitle")}</DialogTitle>
          <DialogDescription>{t("settings.snippets.sidebar.dialog.discardDescription", { name: props.selectedSnippetName ?? "" })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button testID={part("discard-cancel")} size="sm" variant="ghost" label={t("settings.common.actions.cancel")} onPress={() => pending.set(null)} />
          <Button testID={part("discard-confirm")} size="sm" label={t("settings.snippets.sidebar.dialog.discard")} onPress={discard} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={confirm() !== null} onOpenChange={(open) => { if (!open) confirm.set(null); }}>
      <DialogContent testID={part("delete-dialog")} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.snippets.sidebar.dialog.deleteTitle")}</DialogTitle>
          <DialogDescription>{t("settings.snippets.sidebar.dialog.deleteDescription", { name: confirm()?.name ?? "" })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button testID={part("delete-cancel")} size="sm" variant="ghost" label={t("settings.common.actions.cancel")} onPress={() => confirm.set(null)} />
          <Button testID={part("delete-confirm")} size="sm" disabled={deleting() || !props.host} label={t("settings.common.actions.delete")} onPress={() => void remove()} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </View>;
}

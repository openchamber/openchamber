import { Text, View } from "nsh";

import type { FileTreeDialogData, FileTreeDialogType } from "@/components/layout/sidebarFilesTree/useFileTreeDialogs";

import { t } from "../lib/i18n";
import { ActionToolbar } from "./action-toolbar/action-toolbar";
import type { ToolbarGroup } from "./action-toolbar/action-toolbar";
import { DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon, type IconName } from "./icon";

export type FileTreeToolbarProps = {
  root: string;
  currentDirectory: string;
  canCreateFile: boolean;
  canCreateFolder: boolean;
  canUpload: boolean;
  isUploading: boolean;
  showGitignored: boolean;
  onOpenDialog: (type: FileTreeDialogType, data: FileTreeDialogData) => void;
  onPickFiles: (directory: string) => void;
  onRefresh: () => void;
  onCollapseAll: () => void;
  setFilesViewShowGitignored?: (value: boolean) => void;
  testID?: string;
};

function AddMenuItem(props: {
  id?: string;
  icon: IconName;
  label: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem testID={props.id} accessibilityLabel={props.label} disabled={props.disabled} onSelect={props.onSelect}>
      <Icon name={props.icon} class="me-2 size-3.5 text-muted-foreground" />
      <Text class="text-[13.5px] leading-[20px] text-surface-elevated-foreground antialiased">{props.label}</Text>
    </DropdownMenuItem>
  );
}

export function FileTreeToolbar(props: FileTreeToolbarProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const create = (type: "createFile" | "createFolder") =>
    props.onOpenDialog(type, { path: props.currentDirectory, type: "directory" });
  const canUploadNow = () => Boolean(props.root) && !props.isUploading;
  const menuOnly: ToolbarGroup = [
    {
      id: "gitignored",
      get label() { return t("filesView.tree.actions.showGitignored"); },
      icon: "file-forbid",
      get pressed() { return props.showGitignored; },
      onSelect: () => props.setFilesViewShowGitignored?.(!props.showGitignored),
    },
    {
      id: "refresh",
      get label() { return t("sidebarFilesTree.actions.refreshTitle"); },
      icon: "refresh",
      onSelect: () => props.onRefresh(),
    },
    {
      id: "collapse-all",
      get label() { return t("sidebarFilesTree.actions.collapseAllTitle"); },
      icon: "collapse-vertical",
      onSelect: () => props.onCollapseAll(),
    },
  ];

  return (
    <View testID={props.testID} class="shrink-0">
      <ActionToolbar
        class="shrink-0 gap-0.5"
        moreLabel={t("documentToolbar.moreActions")}
        groups={[[
          (props.canCreateFile || props.canCreateFolder || props.canUpload) && {
            id: id("add") ?? "add",
            label: t("sidebarFilesTree.actions.addMenuTitle"),
            icon: props.isUploading ? "loader-4" : "add",
            iconClass: props.isUploading ? "animate-spin" : undefined,
            menu: () => (
              <>
                {props.canCreateFile ? (
                  <AddMenuItem id={id("new-file")} icon="file-add" label={t("sidebarFilesTree.menu.newFile")}
                    onSelect={() => create("createFile")} />
                ) : null}
                {props.canCreateFolder ? (
                  <AddMenuItem id={id("new-folder")} icon="folder-add" label={t("sidebarFilesTree.menu.newFolder")}
                    onSelect={() => create("createFolder")} />
                ) : null}
                {props.canUpload ? (
                  <AddMenuItem id={id("upload")} icon="upload-2" label={t("sidebarFilesTree.menu.uploadFiles")}
                    disabled={!canUploadNow()} onSelect={() => {
                      if (canUploadNow()) props.onPickFiles(props.root);
                    }} />
                ) : null}
              </>
            ),
          },
        ]]}
        menuOnly={menuOnly}
      />
    </View>
  );
}

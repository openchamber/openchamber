import { Clipboard, platform, Text, View } from "nsh";
import type { JSX } from "nsh";

import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { FilesAPI } from "@/lib/api/types";
import { startFileDownload } from "@/lib/fileDownloadManager";
import type { GuestActionEntry } from "@/lib/guests/actions";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { FileTreeChevron, FileTreeFileMarkers, FileTreeFolderBadge, FileTreeIndentGuides, FileTreeRowEnd, fileTreeRowEndFill } from "./file-tree-row-parts";
import { FileTypeIcon } from "./file-type-icon";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";

type DialogType = "createFile" | "createFolder" | "rename" | "delete";

export type GuestFileActionItem = {
  kind: "file";
  action: string;
  directory: string | null;
  path: string;
  isDirectory: boolean;
};

export type FileRowProps = {
  node: FileNode;
  root: string;
  isExpanded: boolean;
  isActive: boolean;
  isMobile: boolean;
  isBrowserClient: boolean;
  alwaysShowActions: boolean;
  depth: number;
  isOpen: boolean;
  status?: FileTreeGitStatus | null;
  badge?: { modified: number; added: number } | null;
  permissions: {
    canRename: boolean;
    canCreateFile: boolean;
    canCreateFolder: boolean;
    canDelete: boolean;
    canReveal: boolean;
  };
  downloadFile?: FilesAPI["downloadFile"];
  contextMenuPath: string | null;
  setContextMenuPath: (path: string | null) => void;
  rightClickMenuPath: string | null;
  setRightClickMenuPath: (path: string | null) => void;
  onSelect: (node: FileNode) => void;
  onToggle: (path: string) => void;
  onRevealPath: (path: string) => void;
  onOpenDialog: (type: DialogType, data: { path: string; name?: string; type?: "file" | "directory" }) => void;
  canUpload: boolean;
  onPickFiles: (directory: string) => void;
  guestActions: GuestActionEntry[];
  guestActionsWhere?: (entries: readonly GuestActionEntry[], where: "file") => GuestActionEntry[];
  runGuestAction?: (entry: GuestActionEntry, item: GuestFileActionItem) => void;
  getDisplayPath?: (root: string | null, path: string) => string;
  desktopLocalOrigin?: boolean;
  openDesktopPath?: (path: string) => Promise<boolean>;
  testID?: string;
};

type MenuSlots = {
  Item: typeof DropdownMenuItem;
  Separator: typeof DropdownMenuSeparator;
  prefix: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

const revealLabelKey = () =>
  platform.os === "macos"
    ? "common.revealPath.finder"
    : platform.os === "windows"
      ? "common.revealPath.fileExplorer"
      : "common.revealPath.fileManager";

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

function MenuEntry(props: {
  slots: MenuSlots;
  id: string;
  base?: string;
  label: string;
  destructive?: boolean;
  onSelect: () => void;
  leading: JSX.Element;
}) {
  const Item = props.slots.Item;
  return (
    <Item
      testID={part(props.base, `${props.slots.prefix}-${props.id}`)}
      accessibilityLabel={props.label}
      class={props.destructive ? "text-destructive focus:text-destructive" : undefined}
      onSelect={props.onSelect}
    >
      {props.leading}
      <Text>{props.label}</Text>
    </Item>
  );
}

export function FileRow(props: FileRowProps) {
  const isDir = () => props.node.type === "directory";
  const canDownload = () => !isDir() && Boolean(props.downloadFile);
  const canRevealPath = () => props.permissions.canReveal && !props.isBrowserClient;
  const canUploadHere = () => isDir() && props.canUpload;
  const hasMenuActions = () => {
    const { canRename, canCreateFile, canCreateFolder, canDelete } = props.permissions;
    return canRename || canCreateFile || canCreateFolder || canUploadHere() || canDelete || canDownload() || canRevealPath();
  };
  const fileActions = () => props.guestActionsWhere?.(props.guestActions, "file") ?? [];

  const handleInteraction = () => {
    if (isDir()) props.onToggle(props.node.path);
    else props.onSelect(props.node);
  };

  const handleMenuButtonClick = () => {
    props.setRightClickMenuPath(null);
    props.setContextMenuPath(props.node.path);
  };

  const copy = (text: string, success: string) => {
    void Clipboard.writeText(text).then((result) => {
      if (result !== "failed") {
        toast.success(success);
        return;
      }
      toast.error(t("sidebarFilesTree.toast.copyFailed"));
    });
  };

  const renderMenuItems = (slots: MenuSlots) => {
    const { Separator } = slots;
    const node = props.node;
    const { canRename, canCreateFile, canCreateFolder, canDelete } = props.permissions;
    const entry = (id: string, leading: JSX.Element, label: string, onSelect: () => void, destructive = false) => (
      <MenuEntry slots={slots} id={id} base={props.testID} leading={leading} label={label} onSelect={onSelect} destructive={destructive} />
    );
    return (
      <>
        {canRename ? entry("rename", <Icon name="edit" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.rename"), () => props.onOpenDialog("rename", node)) : null}
        {entry("copy-path", <Icon name="link" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.copyPath"), () => copy(node.path, t("sidebarFilesTree.toast.pathCopied")))}
        {entry("copy-relative-path", <Icon name="file-copy-2" class="me-2 size-4 text-muted-foreground" />, t("filesView.tree.menu.copyRelativePath"), () =>
          copy(props.getDisplayPath?.(props.root, node.path) || node.path, t("filesView.toast.relativePathCopied")),
        )}
        {!isDir() && props.downloadFile
          ? entry("download", <Icon name="download" class="me-2 size-4 text-muted-foreground" />, t(props.isBrowserClient ? "sidebarFilesTree.menu.download" : "sidebarFilesTree.menu.save"), () => {
              void startFileDownload(props.downloadFile, node.path, props.root ? { directory: props.root } : undefined, translate);
            })
          : null}
        {canRevealPath() ? entry("reveal", <Icon name="folder-received" class="me-2 size-4 text-muted-foreground" />, t(revealLabelKey()), () => props.onRevealPath(node.path)) : null}
        {!isDir() && canRevealPath() && props.desktopLocalOrigin === true
          ? entry("open-default", <Icon name="external-link" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.openInDefaultApp"), () => {
              void props.openDesktopPath?.(node.path).then((opened) => {
                if (!opened) toast.error(t("sidebarFilesTree.toast.operationFailed"));
              });
            })
          : null}
        {fileActions().length > 0 ? <Separator /> : null}
        {fileActions().map((action) => (
          <MenuEntry
            slots={slots}
            id={`guest-${action.guest.id}-${action.action.id}`}
            base={props.testID}
            label={action.action.label}
            leading={<GuestIcon icon={action.icon} iconSrc={action.iconSrc} class={cx("me-2 size-4", !action.iconSrc && "text-muted-foreground")} />}
            onSelect={() =>
              props.runGuestAction?.(action, {
                kind: "file",
                action: action.action.id,
                directory: props.root || null,
                path: node.path,
                isDirectory: isDir(),
              })
            }
          />
        ))}
        {isDir() && (canCreateFile || canCreateFolder || canUploadHere()) ? (
          <>
            <Separator />
            {canCreateFile ? entry("new-file", <Icon name="file-add" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.newFile"), () => props.onOpenDialog("createFile", node)) : null}
            {canCreateFolder ? entry("new-folder", <Icon name="folder-add" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.newFolder"), () => props.onOpenDialog("createFolder", node)) : null}
            {canUploadHere() ? entry("upload", <Icon name="upload-2" class="me-2 size-4 text-muted-foreground" />, t("sidebarFilesTree.menu.uploadFiles"), () => props.onPickFiles(node.path)) : null}
          </>
        ) : null}
        {canDelete ? (
          <>
            <Separator />
            {entry("delete", <Icon name="delete-bin" class="me-2 size-4" />, t("sidebarFilesTree.menu.delete"), () => props.onOpenDialog("delete", node), true)}
          </>
        ) : null}
      </>
    );
  };

  const rowFill = () => (props.isActive ? "bg-interactive-selection" : "bg-background group-hover:bg-interactive-hover");

  return (
    <ContextMenu
      open={props.rightClickMenuPath === props.node.path}
      onOpenChange={(open) => props.setRightClickMenuPath(open ? props.node.path : null)}
      disabled={props.isMobile || !hasMenuActions()}
      triggerTestID={props.testID}
      triggerFocusable={false}
      triggerClass="group relative flex items-center"
      popupClass="min-w-[180px]"
      trigger={
        <>
          <FileTreeIndentGuides depth={props.depth} />
          <View
            testID={part(props.testID, "row")}
            role="button"
            accessibilityLabel={props.node.name}
            accessibilityState={{ selected: props.isActive, expanded: isDir() ? props.isExpanded : undefined }}
            onPress={handleInteraction}
            class={cx(
              "group flex w-max min-w-full shrink-0 items-center gap-1.5 rounded-md py-1 text-start transition-colors duration-150",
              props.isActive
                ? "bg-interactive-selection text-interactive-selection-foreground"
                : "text-foreground/90 hover:bg-interactive-hover hover:text-foreground",
            )}
            style={{ paddingLeft: FILE_TREE_BASE_PADDING_PX + props.depth * FILE_TREE_INDENT_PX }}
          >
            {isDir() ? (
              <FileTreeChevron expanded={props.isExpanded} />
            ) : (
              <FileTypeIcon filePath={props.node.path} extension={props.node.extension} class="ms-0.5 size-3.5" />
            )}
            <Text
              testID={part(props.testID, "name")}
              class="shrink-0 grow whitespace-nowrap text-[12.5px] leading-[18px]"
              style={{ width: "max-content" }}
              tooltip={<TooltipContent><Text>{props.node.path}</Text></TooltipContent>}
            >
              {props.node.name}
            </Text>
            <FileTreeRowEnd className="pe-2" fillClass={fileTreeRowEndFill(props.isActive)}>
              {!isDir() ? <FileTreeFileMarkers isOpen={props.isOpen} status={props.status} /> : null}
              {isDir() && props.badge ? <FileTreeFolderBadge badge={props.badge} /> : null}
            </FileTreeRowEnd>
          </View>
          {hasMenuActions() && touch ? (
            <View
              testID={part(props.testID, "actions")}
              class={cx(
                "-ms-7 w-7 self-stretch flex items-center pe-1 transition-opacity",
                rowFill(),
                props.alwaysShowActions ? "opacity-100" : "opacity-0 group-hover:opacity-100 has-focus-visible:opacity-100",
              )}
            >
              <DropdownMenu
                open={props.contextMenuPath === props.node.path}
                onOpenChange={(open) => {
                  if (!open) props.setContextMenuPath(null);
                  else if (!takesTooltipPress()) handleMenuButtonClick();
                }}
                align="end"
                side="bottom"
                trigger={
                  <Button
                    testID={part(props.testID, "more")}
                    variant="ghost"
                    size="icon"
                    class="size-6"
                    accessibilityLabel={t("diffView.actions.moreActions")}
                    closeOnLift
                    tooltip={rowTooltip(t("diffView.actions.moreActions"))}
                  >
                    <Icon name="more-2-fill" class="size-4" />
                  </Button>
                }
              >
                {renderMenuItems({ Item: DropdownMenuItem, Separator: DropdownMenuSeparator, prefix: "menu" })}
              </DropdownMenu>
            </View>
          ) : null}
        </>
      }
    >
      {renderMenuItems({ Item: ContextMenuItem, Separator: ContextMenuSeparator, prefix: "context" })}
    </ContextMenu>
  );
}

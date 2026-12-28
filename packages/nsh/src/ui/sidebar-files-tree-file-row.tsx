import { Clipboard, platform, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { FileDropZone } from "openchamber-native";

import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import type { FileTreeEntry } from "@/components/layout/fileTreeMoveDrag";
import { getParentPath } from "@/components/layout/sidebarFilesTree/treePaths";
import { fileTreeRowPaddingLeft, fileTreeRowStateClassName, type FileTreeGitStatus } from "@/components/views/files/fileTreeRow";
import type { FilesAPI } from "@/lib/api/types";
import { startFileDownload } from "@/lib/fileDownloadManager";
import type { GuestActionEntry } from "@/lib/guests/actions";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { fileTreeDropZone, type FileTreeDroppedFiles } from "./file-tree-drop";
import { FileTreeChevron, FileTreeFileMarkers, FileTreeFolderBadge, FileTreeIndentGuides, FileTreeRowEnd, fileTreeRowEndFill } from "./file-tree-row-parts";
import { FileTypeIcon } from "./file-type-icon";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { toast } from "./toast";
import { rowTooltip } from "./row-tooltip";
import { TooltipContent } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";

export type RevealLabelKey = "common.revealPath.finder" | "common.revealPath.fileExplorer" | "common.revealPath.fileManager";

export type FileTreeDropData = FileTreeDroppedFiles;

export type GuestFileActionRequest = { kind: "file"; action: string; directory: string | null; path: string; isDirectory: boolean };

export type FileRowProps = {
  node: FileNode;
  root: string;
  isExpanded: boolean;
  isActive: boolean;
  isBrowserClient: boolean;
  depth: number;
  isOpen: boolean;
  status?: FileTreeGitStatus | null;
  badge?: { modified: number; added: number } | null;
  isDropTarget: boolean;
  isDragSource: boolean;
  canUpload: boolean;
  canMove: boolean;
  permissions: {
    canRename: boolean;
    canCreateFile: boolean;
    canCreateFolder: boolean;
    canDelete: boolean;
    canReveal: boolean;
  };
  downloadFile?: FilesAPI["downloadFile"];
  onSelect: (node: FileNode, options?: { pin?: boolean }) => void;
  onToggle: (path: string) => void;
  onRevealPath: (path: string) => void;
  onOpenDialog: (type: "createFile" | "createFolder" | "rename" | "delete", data: { path: string; name?: string; type?: "file" | "directory" }) => void;
  onSetDropTarget: (path: string | null) => void;
  onDropFiles: (directory: string, dataTransfer: FileTreeDropData) => void;
  onDropStart?: (id: number, directory: string) => void;
  onPickFiles: (directory: string) => void;
  onMoveDragChange: (source: FileTreeEntry | null) => void;
  onSetMoveDropTarget: (path: string | null) => void;
  onMoveDrop: (source: FileTreeEntry, targetDirectory: string) => void;
  guestActions: GuestActionEntry[];
  guestActionsWhere?: (entries: readonly GuestActionEntry[], where: "file") => GuestActionEntry[];
  runGuestAction?: (entry: GuestActionEntry, request: GuestFileActionRequest) => void;
  getRevealLabelKey?: () => RevealLabelKey;
  desktopLocalOriginActive?: boolean;
  openDesktopPath?: (path: string) => Promise<boolean>;
  testID?: string;
};

type MenuParts = {
  Item: typeof DropdownMenuItem;
  Separator: typeof DropdownMenuSeparator;
  prefix: string | undefined;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

const platformRevealLabelKey = (): RevealLabelKey =>
  platform.os === "macos" ? "common.revealPath.finder" : platform.os === "windows" ? "common.revealPath.fileExplorer" : "common.revealPath.fileManager";

const reactOnlyClasses = (classes: string) => classes.split(" ").filter((name) => name && !name.includes("[--")).join(" ");

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const DROP_TARGET_CLASS = "bg-interactive-selection text-interactive-selection-foreground ring-2 ring-inset ring-primary";

function FileRow(props: FileRowProps) {
  const menuOpen = signal(false);
  const isDir = () => props.node.type === "directory";
  const canDownload = () => !isDir() && Boolean(props.downloadFile);
  const canRevealPath = () => props.permissions.canReveal && !props.isBrowserClient;
  const canUploadHere = () => isDir() && props.canUpload;
  const hasMenuActions = () => {
    const { canRename, canCreateFile, canCreateFolder, canDelete } = props.permissions;
    return canRename || canCreateFile || canCreateFolder || canUploadHere() || canDelete || canDownload() || canRevealPath();
  };
  const fileActions = () => props.guestActionsWhere?.(props.guestActions, "file") ?? [];
  const revealLabelKey = (): RevealLabelKey => props.getRevealLabelKey?.() ?? platformRevealLabelKey();
  const uploadDirectory = () => (isDir() ? props.node.path : getParentPath(props.node.path));
  const acceptsFiles = () => props.canUpload && Boolean(uploadDirectory());

  const dropZone = fileTreeDropZone(props, uploadDirectory);

  let button: ViewRef | undefined;
  const handleInteraction = () => {
    button?.focus();
    if (isDir()) props.onToggle(props.node.path);
    else props.onSelect(props.node);
  };

  const handleDoubleClick = () => {
    if (!isDir()) props.onSelect(props.node, { pin: true });
  };

  const copyPath = () => {
    void Clipboard.writeText(props.node.path).then((result) => {
      if (result !== "failed") {
        toast.success(t("sidebarFilesTree.toast.pathCopied"));
        return;
      }
      toast.error(t("sidebarFilesTree.toast.copyFailed"));
    });
  };

  const menuItems = ({ Item, Separator, prefix }: MenuParts): JSX.Element => {
    const item = (part: string, icon: IconName, label: string, onSelect: () => void, tint?: string) => (
      <Item testID={sub(prefix, part)} accessibilityLabel={label} class={tint} onSelect={onSelect}>
        <Icon name={icon} class={`me-2 size-3.5 ${tint ?? "text-muted-foreground"}`} />
        <Text>{label}</Text>
      </Item>
    );
    const node = props.node;
    const download = props.downloadFile;
    const openDesktopPath = props.openDesktopPath;
    return (
      <>
        {props.permissions.canRename ? item("rename", "edit", t("sidebarFilesTree.menu.rename"), () => props.onOpenDialog("rename", node)) : null}
        {item("copy-path", "link", t("sidebarFilesTree.menu.copyPath"), copyPath)}
        {!isDir() && download
          ? item("download", "download", t(props.isBrowserClient ? "sidebarFilesTree.menu.download" : "sidebarFilesTree.menu.save"), () => {
            void startFileDownload(download, node.path, props.root ? { directory: props.root } : undefined, translate);
          })
          : null}
        {canRevealPath() ? item("reveal", "folder-received", t(revealLabelKey()), () => props.onRevealPath(node.path)) : null}
        {!isDir() && canRevealPath() && props.desktopLocalOriginActive && openDesktopPath
          ? item("open-in-default-app", "external-link", t("sidebarFilesTree.menu.openInDefaultApp"), () => {
            void openDesktopPath(node.path).then((opened) => {
              if (!opened) toast.error(t("sidebarFilesTree.toast.operationFailed"));
            });
          })
          : null}
        {fileActions().length > 0 ? <Separator testID={sub(prefix, "guest-separator")} /> : null}
        {fileActions().map((entry) => (
          <Item
            testID={sub(prefix, `guest-${entry.guest.id}-${entry.action.id}`)}
            onSelect={() => props.runGuestAction?.(entry, { kind: "file", action: entry.action.id, directory: props.root || null, path: node.path, isDirectory: isDir() })}
          >
            <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class={`me-2 ${entry.iconSrc ? "size-4" : "size-3.5 text-muted-foreground"}`} />
            <Text>{entry.action.label}</Text>
          </Item>
        ))}
        {isDir() && (props.permissions.canCreateFile || props.permissions.canCreateFolder || canUploadHere()) ? (
          <>
            <Separator testID={sub(prefix, "create-separator")} />
            {props.permissions.canCreateFile ? item("new-file", "file-add", t("sidebarFilesTree.menu.newFile"), () => props.onOpenDialog("createFile", node)) : null}
            {props.permissions.canCreateFolder ? item("new-folder", "folder-add", t("sidebarFilesTree.menu.newFolder"), () => props.onOpenDialog("createFolder", node)) : null}
            {canUploadHere() ? item("upload", "upload-2", t("sidebarFilesTree.menu.uploadFiles"), () => props.onPickFiles(node.path)) : null}
          </>
        ) : null}
        {props.permissions.canDelete ? (
          <>
            <Separator testID={sub(prefix, "delete-separator")} />
            {item("delete", "delete-bin", t("sidebarFilesTree.menu.delete"), () => props.onOpenDialog("delete", node), "text-destructive")}
          </>
        ) : null}
      </>
    );
  };

  const rowClass = () => cx(
    "group w-full flex-row items-center gap-1.5 rounded-md py-1 text-start",
    props.isDropTarget ? DROP_TARGET_CLASS : reactOnlyClasses(fileTreeRowStateClassName(props.isActive)),
    !props.isDropTarget && !props.isActive && "focus-visible:bg-interactive-hover focus-visible:text-foreground",
    props.isDragSource && "opacity-50",
  );

  return (
    <ContextMenu
      disabled={!hasMenuActions()}
      triggerTestID={props.testID}
      triggerFocusable={false}
      triggerClass="group relative h-[1.625rem] flex-row items-center text-[12.5px] leading-[18px]"
      popupClass="min-w-[180px]"
      trigger={
        <>
          <FileTreeIndentGuides depth={props.depth} />
          <FileDropZone
            class="w-max min-w-full shrink-0"
            {...dropZone}
            onFileDragEnter={() => { if (acceptsFiles()) props.onSetDropTarget(uploadDirectory()); }}
            onFileDragLeave={() => props.onSetDropTarget(null)}
          >
            <View
              ref={(node) => { button = node; }}
              testID={sub(props.testID, "button")}
              role="button"
              accessibilityLabel={props.node.name}
              focusable
              onPress={(event) => {
                handleInteraction();
                if (event.clickCount === 2) handleDoubleClick();
              }}
              class={rowClass()}
              style={{ paddingStart: Number.parseFloat(fileTreeRowPaddingLeft(props.depth)) }}
            >
              {isDir() ? (
                <FileTreeChevron expanded={props.isExpanded} />
              ) : (
                <FileTypeIcon filePath={props.node.path} extension={props.node.extension} class="ms-0.5 size-3.5" />
              )}
              <Text
                class="shrink-0 grow whitespace-nowrap text-[12.5px] leading-[18px]"
                style={{ width: "max-content" }}
                tooltip={<TooltipContent testID={sub(props.testID, "path")}><Text>{props.node.path}</Text></TooltipContent>}
              >
                {props.node.name}
              </Text>
              <FileTreeRowEnd
                className="pe-2"
                fillClass={fileTreeRowEndFill(props.isActive || props.isDropTarget === true)}
                ringClass={props.isDropTarget ? "border-primary" : undefined}
              >
                {!isDir() ? <FileTreeFileMarkers isOpen={props.isOpen} status={props.status} /> : null}
                {isDir() && props.badge ? <FileTreeFolderBadge badge={props.badge} /> : null}
              </FileTreeRowEnd>
            </View>
          </FileDropZone>
          {hasMenuActions() && touch ? (
            <View testID={sub(props.testID, "menu-lane")} class="-ms-7 w-7 pe-1 opacity-0 group-hover:opacity-100 has-focus-visible:opacity-100">
              <DropdownMenu
                testID={sub(props.testID, "menu")}
                open={menuOpen()}
                onOpenChange={(open) => {
                  if (!open || !takesTooltipPress()) menuOpen.set(open);
                }}
                align="end"
                side="bottom"
                trigger={
                  <Button
                    testID={sub(props.testID, "menu-trigger")}
                    variant="ghost"
                    size="icon"
                    class="h-6 w-6"
                    accessibilityLabel={t("diffView.actions.moreActions")}
                    closeOnLift
                    tooltip={rowTooltip(t("diffView.actions.moreActions"), { side: "bottom" })}
                  >
                    <Icon name="more-2-fill" class="h-4 w-4" />
                  </Button>
                }
              >
                {menuItems({ Item: DropdownMenuItem, Separator: DropdownMenuSeparator, prefix: sub(props.testID, "menu") })}
              </DropdownMenu>
            </View>
          ) : null}
        </>
      }
    >
      {menuItems({ Item: ContextMenuItem, Separator: ContextMenuSeparator, prefix: sub(props.testID, "context") })}
    </ContextMenu>
  );
}

export const MemoizedFileRow = FileRow;

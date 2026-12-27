import { Text, View } from "nsh";
import type { JSX, PressEvent } from "nsh";
import type { ToolPopupContent, ShowToolPopup } from "@/components/chat/message/types";
import { formatFileSize } from "@/lib/fileSize";
import type { AttachmentOpenTarget, IssueLinkKind } from "@/lib/messages/attachmentPreview";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { trackerPresentation } from "@/lib/trackers/presentation";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import type { VSCodeActiveEditorFile } from "@/sync/input-store";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { createPressFocus } from "./press-focus";
import { ProviderIcon } from "./provider-icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { StatusImage } from "./status-image";
import { TooltipContent, TooltipView } from "./tooltip";

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const TILE_HOVER = "bg-oc-tile hover:bg-oc-tile-hover";

export type ActiveEditorFileSuggestionProps = {
  activeEditorFile?: VSCodeActiveEditorFile | null;
  attachedFiles?: readonly Pick<AttachedFile, "source" | "vscodeSource" | "vscodePath" | "filename">[];
  isVSCodeRuntime?: boolean;
  addVSCodeFileAttachment?: (filePath: string, fileName: string, fileSize: number | null) => void;
  addVSCodeSelectionAttachment?: (filePath: string, selection: { filename: string; text: string }) => Promise<void>;
  onError?: (message: string) => void;
  testID?: string;
};

function SuggestionButton(props: { label: string; icon: IconName; onPress: () => void; testID?: string }) {
  return () => (
    <TooltipView
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      tooltip={
        <TooltipContent side="top" sideOffset={6}>
          {props.label}
        </TooltipContent>
      }
      class="h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-interactive-hover"
    >
      <Icon name={props.icon} class="h-4 w-4" />
    </TooltipView>
  );
}

export function ActiveEditorFileSuggestion(props: ActiveEditorFileSuggestionProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const editor = props.activeEditorFile ?? null;
    if (!props.isVSCodeRuntime || !editor) return null;
    const attached = props.attachedFiles ?? [];
    const { filePath, fileName, relativePath, selection, fileSize } = editor;
    const isFileAttached = attached.some(
      (file) => file.source === "vscode" && file.vscodeSource === "file" && (file.vscodePath || "") === filePath,
    );
    const selectionRange = selection
      ? selection.startLine === selection.endLine
        ? `${selection.startLine}`
        : `${selection.startLine}-${selection.endLine}`
      : "";
    const selectionLabel = selection ? `${relativePath}:${selectionRange}` : "";
    const isSelectionAttached =
      Boolean(selectionLabel) &&
      attached.some(
        (file) => file.source === "vscode" && file.vscodeSource === "selection" && file.filename === selectionLabel && file.vscodePath === filePath,
      );
    if (isFileAttached && (!selection || isSelectionAttached)) return null;
    const ext = fileName.split(".").pop() || "";
    const showSelectionPin = Boolean(selection) && !isSelectionAttached;
    const showFileAdd = !showSelectionPin && !isFileAttached;
    if (!showSelectionPin && !showFileAdd) return null;
    const addFile = () => {
      try {
        props.addVSCodeFileAttachment?.(filePath, fileName, fileSize);
      } catch (error) {
        if (error instanceof Error) props.onError?.(error.message);
      }
    };
    const pinSelection = () => {
      if (!selection) return;
      void props.addVSCodeSelectionAttachment?.(filePath, { filename: selectionLabel, text: selection.text });
    };
    const chip = "flex-row items-center gap-1 rounded-sm border border-dashed border-interactive-border bg-transparent pe-1 text-[12px] leading-[16px] italic text-muted-foreground";
    return (
      <View testID={props.testID} class="flex-row items-center">
        {showSelectionPin ? (
          <View testID={id("selection")} class={chip}>
            <SuggestionButton
              testID={id("pin")}
              label={t("chat.fileAttachment.activeEditor.pinSelection")}
              icon="pushpin-2"
              onPress={pinSelection}
            />
            <FileTypeIcon filePath={fileName} extension={ext} class="h-4 w-4 shrink-0" />
            <Text testID={id("selection-label")} class="whitespace-nowrap text-[12px] leading-[16px]">{`${fileName}:${selectionRange}`}</Text>
          </View>
        ) : null}
        {showFileAdd ? (
          <View testID={id("file")} class={chip}>
            <SuggestionButton
              testID={id("add")}
              label={t("chat.fileAttachment.activeEditor.addFile", { name: fileName })}
              icon="add"
              onPress={addFile}
            />
            <FileTypeIcon filePath={fileName} extension={ext} class="h-4 w-4 shrink-0" />
            <Text testID={id("file-label")} class="max-w-[220px] truncate whitespace-nowrap text-[12px] leading-[16px]">{fileName}</Text>
          </View>
        ) : null}
      </View>
    );
  };
}

export type FilePart = {
  id?: string;
  type: string;
  mime?: string;
  url?: string;
  filename?: string;
  size?: number;
  source?: object;
};

export type FileAttachmentDetails = {
  name: string;
  issueLinkKind: IssueLinkKind | null;
  issueProvider?: SourceControlProviderDescriptor | null;
  trackerProvider?: string | null;
  openTarget: AttachmentOpenTarget | null;
  diagramPath?: string;
  popup?: ToolPopupContent;
};

export type MessageFilesDisplayProps = {
  files: FilePart[];
  onShowPopup?: ShowToolPopup;
  thumbnail?: () => JSX.Element;
  compact?: boolean;
  compactTilesOnly?: boolean;
  className?: string;
  describeAttachment?: (file: FilePart, files: readonly FilePart[]) => FileAttachmentDetails;
  openAttachment?: (target: AttachmentOpenTarget, event: PressEvent) => void;
  openContextFile?: (path: string) => void;
  testID?: string;
};

const fallbackDetails = (file: FilePart): FileAttachmentDetails => {
  const path = file.filename || file.url || "";
  return {
    name: path.replace(/\\/g, "/").split("/").pop() || path,
    issueLinkKind: null,
    openTarget: null,
  };
};

function IssueLinkIcon(props: { details: FileAttachmentDetails; class: string }) {
  return () => {
    const kind = props.details.issueLinkKind;
    if (kind === "repository-issue" && props.details.issueProvider) {
      return <ProviderIcon descriptor={props.details.issueProvider} className={props.class} />;
    }
    if (kind === "tracker-item") {
      const icon = trackerPresentation(props.details.trackerProvider).icon;
      return <Icon name={isIconName(icon) ? icon : "record-circle"} class={props.class} />;
    }
    return <Icon name={kind === "guest-issue" ? "attachment-2" : "git-pull-request"} class={props.class} />;
  };
}

export function MessageFilesDisplay(props: MessageFilesDisplayProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const fileItems = () => props.files.filter((file) => file.type === "file" && (file.mime || file.url));
  const describe = (file: FilePart) => props.describeAttachment?.(file, fileItems()) ?? fallbackDetails(file);
  const openTargetOf = (details: FileAttachmentDetails) =>
    details.openTarget?.kind === "popup" && !props.onShowPopup ? null : details.openTarget;
  const open = (target: AttachmentOpenTarget, event: PressEvent) => {
    if (props.openAttachment) {
      props.openAttachment(target, event);
      return;
    }
    if (target.kind === "popup") props.onShowPopup?.(target.popup);
  };

  const compactTile = (file: FilePart, index: number): JSX.Element => {
    const details = describe(file);
    const fileName = details.name || "File";
    const target = openTargetOf(details);
    const kind = details.issueLinkKind;
    const isImage = Boolean(file.mime?.startsWith("image/") && (file.url || props.thumbnail)) && !kind;
    const sizeText = formatFileSize(file.size);
    const ext = fileName.includes(".") ? fileName.split(".").pop() ?? "" : "";
    const kindText = [kind ? null : ext.toUpperCase() || null, sizeText || null].filter(Boolean).join(" · ");
    const pressFocus = createPressFocus();
    return (
      <TooltipView
        ref={pressFocus.ref}
        testID={id(`tile-${index}`)}
        role="button"
        accessibilityLabel={fileName}
        disabled={!target}
        focusable={target !== null}
        onPressDown={target ? pressFocus.onPressDown : undefined}
        onPress={target ? (event) => open(target, event) : undefined}
        onFocus={pressFocus.onFocus}
        onBlur={pressFocus.onBlur}
        tooltip={
          <TooltipContent side="top" sideOffset={6} class="px-2 py-1 text-[12.5px] leading-[18px]">
            {`${fileName}${sizeText ? ` (${sizeText})` : ""}`}
          </TooltipContent>
        }
        class={cx(
          "relative h-16 flex-none overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-ring",
          isImage ? "w-16 bg-muted/10 cursor-zoom-in" : "w-36 flex-col justify-between bg-oc-tile px-2 py-1 enabled:hover:text-foreground",
        )}
      >
        {isImage && props.thumbnail ? props.thumbnail() : isImage && file.url ? (
          <StatusImage
            testID={id(`tile-${index}-image`)}
            src={file.url}
            alt={fileName}
            variant="thumbnail"
            class="absolute inset-0 h-full w-full"
            imgClass="h-full w-full object-cover"
          />
        ) : (
          <>
            <Text testID={id(`tile-${index}-name`)} class="max-h-[32px] overflow-hidden text-start text-[12.5px] leading-tight text-foreground">
              {fileName}
            </Text>
            <View class="min-w-0 flex-row items-center gap-1">
              {kind ? (
                <IssueLinkIcon details={details} class="h-3 w-3 shrink-0 text-muted-foreground" />
              ) : (
                <FileTypeIcon filePath={fileName} extension={ext} class="h-3 w-3 shrink-0" />
              )}
              {kindText ? (
                <Text testID={id(`tile-${index}-kind`)} class="min-w-0 truncate whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">
                  {kindText}
                </Text>
              ) : null}
            </View>
          </>
        )}
      </TooltipView>
    );
  };

  const fileTile = (file: FilePart, index: number): JSX.Element => {
    const compact = props.compact === true;
    const details = describe(file);
    const fileName = details.name;
    const sizeText = formatFileSize(file.size);
    const kind = details.issueLinkKind;
    const textSize = compact ? "text-[12px] leading-[16px]" : "text-[14px] leading-[20px]";
    const iconSize = compact ? "h-3.5 w-3.5" : "h-4 w-4";
    const tooltip = (text: string) => <TooltipContent>{text}</TooltipContent>;
    const withSize = `${fileName}${sizeText ? ` (${sizeText})` : ""}`;

    if (file.mime?.startsWith("image/") && file.url) {
      return (
        <View testID={id(`file-${index}`)} class="group relative aspect-video overflow-hidden rounded-lg border border-edge-muted bg-muted/10">
          <StatusImage src={file.url} alt={fileName} variant="thumbnail" class="h-full w-full" imgClass="h-full w-full object-cover" />
          <View class="absolute inset-0 bg-linear-to-t from-black/60 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
          <View class="absolute bottom-0 inset-s-0 inset-e-0 p-2 text-white opacity-0 transition-opacity group-hover:opacity-100">
            <Text class="truncate text-[12px] leading-[16px] font-medium">{fileName}</Text>
            {sizeText ? <Text class="text-[12px] leading-[16px] opacity-80">{sizeText}</Text> : null}
          </View>
        </View>
      );
    }

    if (kind && file.url) {
      const url = file.url;
      return (
        <TooltipView
          testID={id(`file-${index}`)}
          role="button"
          accessibilityLabel={fileName}
          onPress={(event) => open({ kind: "external", url }, event)}
          tooltip={tooltip(withSize)}
          class={cx("flex-row items-center gap-2 rounded-lg p-2", TILE_HOVER, textSize)}
        >
          <View class="shrink-0">
            <IssueLinkIcon details={details} class={`text-muted-foreground ${iconSize}`} />
          </View>
          <View class="min-w-0 flex-1">
            <Text testID={id(`file-${index}-name`)} class="truncate whitespace-nowrap text-start font-medium">{fileName}</Text>
            {sizeText ? <Text class="text-[12px] leading-[16px] text-muted-foreground">{sizeText}</Text> : null}
          </View>
        </TooltipView>
      );
    }

    const diagramPath = details.diagramPath;
    if (diagramPath) {
      return (
        <TooltipView
          testID={id(`file-${index}`)}
          role="button"
          accessibilityLabel={fileName}
          onPress={() => props.openContextFile?.(diagramPath)}
          tooltip={tooltip(t("chat.fileAttachment.openInDiagram"))}
          class={cx("cursor-pointer flex-row items-center gap-2 rounded-lg p-2", TILE_HOVER, textSize)}
        >
          <Icon name="file" class={`shrink-0 text-muted-foreground ${iconSize}`} />
          <View class="min-w-0 flex-1">
            <Text testID={id(`file-${index}-name`)} class="truncate whitespace-nowrap text-start font-medium">{fileName}</Text>
            <Text class="text-[12px] leading-[16px] text-status-info">{t("chat.fileAttachment.openInDiagram")}</Text>
          </View>
          <Icon name="external-link" class={`shrink-0 text-muted-foreground ${compact ? "h-3 w-3" : "h-3.5 w-3.5"}`} />
        </TooltipView>
      );
    }

    const fileIcon: IconName = file.mime?.startsWith("image/") ? "file-image" : file.mime?.includes("pdf") ? "file-pdf" : "file";
    return (
      <TooltipView
        testID={id(`file-${index}`)}
        role="button"
        accessibilityLabel={fileName}
        onPress={() => {
          if (details.popup) props.onShowPopup?.(details.popup);
        }}
        tooltip={tooltip(withSize)}
        class={cx("flex-row items-center gap-2 rounded-lg p-2", TILE_HOVER, textSize)}
      >
        <View class="shrink-0">
          <Icon name={fileIcon} class={`text-muted-foreground ${iconSize}`} />
        </View>
        <View class="min-w-0 flex-1">
          <Text testID={id(`file-${index}-name`)} class="truncate whitespace-nowrap text-start font-medium">{fileName}</Text>
          {sizeText ? <Text class="text-[12px] leading-[16px] text-muted-foreground">{sizeText}</Text> : null}
        </View>
      </TooltipView>
    );
  };

  return () => {
    const items = fileItems();
    if (items.length === 0) return null;
    if (props.compact) {
      const tiles = items.map((file, index) => compactTile(file, index));
      if (props.compactTilesOnly) return <>{tiles}</>;
      return (
        <ScrollableOverlay
          testID={props.testID}
          outerClass={cx("-mx-1 w-auto", props.className ?? "mt-1.5")}
          class="px-1 py-0.5"
          fillContainer={false}
          reserveScrollbar={false}
        >
          <View class="flex-row gap-1.5">{tiles}</View>
        </ScrollableOverlay>
      );
    }
    return (
      <View testID={props.testID} class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((file, index) => fileTile(file, index))}
      </View>
    );
  };
}

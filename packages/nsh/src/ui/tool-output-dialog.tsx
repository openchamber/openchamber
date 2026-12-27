import { computed, effect, platform, signal, Text, untracked, View, windowSize } from "nsh";
import { z } from "zod";
import type { JSX } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";
import {
  getMermaidDataUrlSourcePromise,
  isCurrentMermaidLoadRequest,
  isMermaidLoadFailure,
  MermaidLoadFailure,
  nextMermaidLoadRequestId,
} from "@/components/chat/message/toolOutputDialogMermaid";
import type { DiffViewMode, ToolPopupContent } from "@/components/chat/message/types";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import type { JsonValue } from "@/lib/opencode/model";
import { useGuestToolPresentation } from "@/lib/guests/tool-presentation";
import { isShellTool, isSubagentTool, isWriteTool } from "@/lib/opencode/tools";
import { registerBackLayer } from "@/lib/mobileBackLayers";
import { TABLET_LAYOUT_MIN_SHORT_SIDE_PX } from "@/lib/runtimeSurface";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";

import { holdDialogOpen } from "./dialog/open-dialogs";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogTitle } from "./dialog/dialog";
import { DiffViewToggle } from "./diff-view-toggle";
import { FileTypeIcon } from "./file-type-icon";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import { ImagePreviewCard } from "./image-preview-card";
import { createGalleryPlace } from "./image-preview-gallery";
import { ImagePreviewPhone } from "./image-preview-phone";
import { JsonTreeView } from "./json-tree/json-tree-view";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { InChatText } from "./root-size";
import { MermaidDiagram } from "./mermaid-diagram";
import { PdfArtifact } from "./pdf-artifact";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { formatInputForDisplay, parseReadToolOutput, renderGlobOutput, renderGrepOutput, renderWebSearchOutput, tryParseJsonOutput } from "./tool-renderers";
import { getToolIcon } from "./tool-presentation";
import { VirtualizedCodeBlock } from "./virtualized-code-block";
import type { CodeLine } from "./virtualized-code-block";
import { t, translate } from "../lib/i18n";

const toolNameSchema = z.string();
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]));
const inputRecordSchema = z.record(z.string(), jsonValueSchema);
const textField = z.union([z.string(), z.number().transform(String)]).optional().catch(undefined);
const inputFieldsSchema = z.object({
  command: textField,
  description: textField,
  prompt: textField,
  agent: textField,
  content: textField,
  path: textField,
  filePath: textField,
  file_path: textField,
});
const readInputSchema = z
  .object({ offset: z.number().optional().catch(undefined), file_path: z.string().optional().catch(undefined), filePath: z.string().optional().catch(undefined), path: z.string().optional().catch(undefined) })
  .catch({ offset: undefined, file_path: undefined, filePath: undefined, path: undefined });

type ReadLine = { text: string; lineNumber: number | null; isInfo: boolean };

const toolNameOf = (popup: ToolPopupContent): string | undefined => {
  const parsed = toolNameSchema.safeParse(popup.metadata?.tool);
  return parsed.success ? parsed.data : undefined;
};

const inputOf = (popup: ToolPopupContent) => {
  const parsed = inputRecordSchema.safeParse(popup.metadata?.input);
  return parsed.success && Object.keys(parsed.data).length > 0 && popup.metadata?.tool !== "patch" ? parsed.data : null;
};

type GalleryItem = NonNullable<NonNullable<ToolPopupContent["image"]>["gallery"]>[number];

type FetchedText = { ok: boolean; status: number; text: () => Promise<string> };

export type ToolOutputDialogProps = {
  animateEntry?: boolean;
  popup: ToolPopupContent;
  onOpenChange: (open: boolean) => void;
  isMobile: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
  downloadImage?: (item: GalleryItem) => (() => Promise<void>) | null;
  runtimeFetch?: (input: string, init?: { query?: Record<string, string> }) => Promise<FetchedText>;
  testID?: string;
};

type PreviewProps = {
  popup: ToolPopupContent;
  onOpenChange: (open: boolean) => void;
  isMobile: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
  testID?: string;
};

const MERMAID_DIALOG_HEADER_HEIGHT = 40;
const COMMAND_LABEL = "Command:";
const SUBAGENT_LABEL = "Subagent Details:";
const INPUT_LABEL = "Input:";
const POPUP_TEXT = "font-mono text-[12px] leading-[22px]";
const POPUP_CODE = { lineHeight: 22 };
const INPUT_CODE_BOX = { backgroundColor: "transparent", padding: 12 };
const FILE_CODE_BOX = { backgroundColor: "transparent", paddingHorizontal: 12, paddingVertical: 10 };
const OUTPUT_CODE_BOX = { backgroundColor: "transparent", padding: 16 };

const PREVIEW_VIEWPORT_LIMITS = {
  mobile: { widthRatio: 0.94, heightRatio: 0.86, padding: 10 },
  desktop: { widthRatio: 0.8, heightRatio: 0.8, padding: 16 },
} as const;

const getPreviewViewportBounds = (viewport: { width: number; height: number }, isMobile: boolean) => {
  const limits = isMobile ? PREVIEW_VIEWPORT_LIMITS.mobile : PREVIEW_VIEWPORT_LIMITS.desktop;
  const paddedWidth = Math.max(160, viewport.width - limits.padding * 2);
  const paddedHeight = Math.max(160, viewport.height - limits.padding * 2);
  return {
    maxWidth: Math.max(160, Math.min(paddedWidth, viewport.width * limits.widthRatio)),
    maxHeight: Math.max(160, Math.min(paddedHeight, viewport.height * limits.heightRatio)),
  };
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const mermaidLoadFailure = (key: I18nKey, params?: I18nParams): MermaidLoadFailure => new MermaidLoadFailure(key, params);

const normalizeFilePath = (rawPath: string): string | null => {
  const input = rawPath.trim();
  if (!input.toLowerCase().startsWith("file://")) return null;
  const isSafeLocalPath = (path: string): boolean => {
    if (!path || /[\0\r\n]/.test(path)) return false;
    const normalized = path.replace(/\\/g, "/");
    if (normalized.split("/").filter(Boolean).includes("..")) return false;
    if (normalized.startsWith("/")) return true;
    return /^[A-Za-z]:\//.test(normalized);
  };
  const decodeLoose = (value: string): string =>
    value.replace(/%([0-9A-Fa-f]{2})/g, (_match, hex: string) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) ? String.fromCharCode(codePoint) : `%${hex}`;
    });
  if (URL.canParse(input)) {
    let pathname = decodeLoose(new URL(input).pathname || "");
    if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
    return isSafeLocalPath(pathname) ? pathname : null;
  }
  const stripped = input.replace(/^file:\/\//i, "");
  const decoded = decodeLoose(stripped);
  return isSafeLocalPath(decoded) ? decoded : isSafeLocalPath(stripped) ? stripped : null;
};

function MermaidPreviewDialog(props: PreviewProps & { runtimeFetch?: ToolOutputDialogProps["runtimeFetch"] }) {
  effect(() => props.popup.open ? holdDialogOpen() : undefined);
  const source = signal(untracked(() => props.popup.mermaid?.source ?? ""));
  const status = signal<"idle" | "loading" | "ready" | "error">(untracked(() => (props.popup.mermaid?.source ? "ready" : "idle")));
  const errorMessage = signal("");
  const viewport = signal({ width: 0, height: 0 });
  const toolbar = signal<(() => JSX.Element) | null>(null);
  let requestId = 0;

  const fetchText = (input: string, init?: { query?: Record<string, string> }, failure?: (status: number) => MermaidLoadFailure) => {
    const run = props.runtimeFetch;
    if (!run) return Promise.reject(mermaidLoadFailure("chat.toolOutputDialog.mermaid.loadFailed"));
    return run(input, init).then((response) => (response.ok ? response.text() : Promise.reject(failure?.(response.status))));
  };

  const load = async () => {
    const target = props.popup.mermaid;
    const request = nextMermaidLoadRequestId(requestId);
    requestId = request;
    if (!target?.url) {
      status.set("error");
      errorMessage.set(t("chat.toolOutputDialog.mermaid.missingSource"));
      return;
    }
    if (target.source) {
      source.set(target.source);
      status.set("ready");
      errorMessage.set("");
      return;
    }
    status.set("loading");
    errorMessage.set("");
    let pending: Promise<string>;
    if (target.url.startsWith("data:")) {
      pending = getMermaidDataUrlSourcePromise(target.url);
    } else if (target.url.toLowerCase().startsWith("file://")) {
      const path = normalizeFilePath(target.url);
      pending = path
        ? fetchText("/api/fs/raw", { query: { path } }, (code) => mermaidLoadFailure("chat.toolOutputDialog.mermaid.readFileFailedWithStatus", { status: code }))
        : Promise.reject(mermaidLoadFailure("chat.toolOutputDialog.mermaid.invalidLocalPath"));
    } else {
      const resolved = URL.canParse(target.url) ? new URL(target.url) : null;
      pending =
        !resolved || (resolved.protocol !== "http:" && resolved.protocol !== "https:")
          ? Promise.reject(mermaidLoadFailure("chat.toolOutputDialog.mermaid.unsupportedUrlProtocol"))
          : fetchText(resolved.toString(), undefined, (code) => mermaidLoadFailure("chat.toolOutputDialog.mermaid.loadFailedWithStatus", { status: code }));
    }
    await pending.then(
      (resolved) => {
        if (!isCurrentMermaidLoadRequest(requestId, request)) return;
        source.set(resolved);
        status.set("ready");
      },
      (error: Error) => {
        if (!isCurrentMermaidLoadRequest(requestId, request)) return;
        status.set("error");
        errorMessage.set(isMermaidLoadFailure(error) ? translate(error.key, error.params) : t("chat.toolOutputDialog.mermaid.loadFailed"));
      },
    );
  };

  effect(() => {
    if (!props.popup.open || !props.popup.mermaid) return;
    untracked(() => void load());
  });

  const size = () => {
    const { maxWidth, maxHeight } = getPreviewViewportBounds(viewport(), props.isMobile);
    return { width: Math.round(maxWidth), height: Math.round(Math.max(160, maxHeight - MERMAID_DIALOG_HEADER_HEIGHT)) };
  };

  const open = computed(() => props.popup.open);

  return (
    <BaseDialog
      open={open()}
      animation="fade"
      accessibilityLabel={props.popup.title}
      onOpenChange={({ open }) => props.onOpenChange(open)}
      onClose={() => props.onOpenChangeComplete?.(false)}
      onOpen={() => props.onOpenChangeComplete?.(true)}
      backdropClass="bg-surface-elevated/70"
      class={cx("flex-1 items-center justify-center pointer-events-none text-surface-elevated-foreground", props.isMobile ? "p-2.5" : "p-4")}
    >
      <View class="absolute inset-0" onLayout={(event) => viewport.set({ width: event.bounds.size.width, height: event.bounds.size.height })} />
      <View testID={props.testID} class="pointer-events-auto flex-col gap-2" style={{ width: size().width }}>
        <View class="flex-row items-center justify-end gap-0.5">
          {() => toolbar()?.()}
          <ToolbarTooltipButton
            id={part(props.testID, "close") ?? "close"}
            label={t("chat.toolOutputDialog.mermaid.closeAria")}
            icon="close"
            onSelect={() => props.onOpenChange(false)}
          />
        </View>
        <View class="relative overflow-hidden" style={{ height: size().height }}>
          {status() === "loading" ? (
            <View testID={part(props.testID, "loading")} class="h-full min-h-28 flex-row items-center justify-center gap-2 text-muted-foreground">
              <Icon name="loader-4" class="h-4 w-4 animate-spin" />
              <Text class="text-[12.5px] leading-[18px]">{t("chat.toolOutputDialog.mermaid.loading")}</Text>
            </View>
          ) : null}
          {status() === "error" ? (
            <View testID={part(props.testID, "error")} class="gap-3 rounded-xl bg-status-error-background p-3">
              <Text class="text-[14px] leading-[22px] text-status-error">{errorMessage() || t("chat.toolOutputDialog.mermaid.renderFailed")}</Text>
              <View
                testID={part(props.testID, "retry")}
                role="button"
                onPress={() => void load()}
                class="self-start rounded-lg border border-interactive-border px-3 py-1.5 text-surface-foreground hover:bg-interactive-hover"
              >
                <Text class="text-[12.5px] leading-[18px]">{t("chat.toolOutputDialog.mermaid.retry")}</Text>
              </View>
            </View>
          ) : null}
          {status() === "ready" ? (
            <View class="h-full">
              <MermaidDiagram code={source()} language="mermaid" isIncomplete={false} fill mermaidControls={{ showPanZoomControls: true, toolbarSlot: toolbar.set }} />
            </View>
          ) : null}
        </View>
      </View>
    </BaseDialog>
  );
}

type OpenedDocument = { src: string; size: number };

function openedDocument(url: string): OpenedDocument | null {
  const encoded = /^data:[^,]*;base64,(.+)$/.exec(url)?.[1];
  if (!encoded) return null;
  const size = Math.floor((encoded.replace(/=+$/, "").length * 3) / 4);
  if (platform.os !== "web") return { src: url, size };
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  return { src: URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), size };
}

function DocumentPreviewDialog(props: PreviewProps) {
  const opened = signal<OpenedDocument | null>(null);
  const address = computed(() => (props.popup.open ? props.popup.document?.url ?? null : null));
  effect(() => {
    const url = address();
    const file = url === null ? null : openedDocument(url);
    if (!file) return;
    opened.set(file);
    return () => {
      if (platform.os === "web") URL.revokeObjectURL(file.src);
      opened.set(null);
    };
  });
  return () => {
    const pdf = props.popup.document;
    if (!pdf) return null;
    const file = opened();
    return (
      <Dialog open={props.popup.open} onOpenChange={props.onOpenChange}>
        <DialogContent testID={props.testID}
          class={cx(`h-[${windowSize().height * 0.9}px] min-h-0 flex-col gap-2 overflow-hidden px-4 pb-4 pt-3`, props.isMobile ? "w-[95%] max-w-[95%]" : "max-w-5xl")}>
          <View class="shrink-0 flex-row items-center gap-2 pe-8">
            <FileTypeIcon filePath={pdf.filename} class="h-4 w-4 shrink-0" />
            <DialogTitle>{props.popup.title}</DialogTitle>
          </View>
          <View class="min-h-0 flex-1 overflow-hidden rounded-xl bg-oc-tile">
            {file ? <PdfArtifact testID={props.testID ? `${props.testID}-pdf` : undefined} src={file.src} name={pdf.filename} sizeBytes={file.size} /> : null}
          </View>
        </DialogContent>
      </Dialog>
    );
  };
}

function InputSection(props: { tool?: string; input: z.infer<typeof inputRecordSchema>; testID?: string }) {
  return () => {
    const { tool, input } = props;
    const fields = inputFieldsSchema.parse(input);
    const value = (key: keyof typeof fields) => fields[key] ?? null;
    const writeTarget = value("path") || value("filePath") || value("file_path") || "";
    const heading = isShellTool(tool) ? COMMAND_LABEL : isSubagentTool(tool) ? SUBAGENT_LABEL : INPUT_LABEL;
    const command = value("command");
    const prompt = value("prompt");
    const content = value("content");
    let body: JSX.Element;
    if (isShellTool(tool) && command) {
      body = <HighlightedCode language="bash" code={command} style={INPUT_CODE_BOX} codeStyle={POPUP_CODE} wrap />;
    } else if (isSubagentTool(tool) && prompt) {
      const description = value("description");
      const agent = value("agent");
      body = (
        <Text class={`${POPUP_TEXT} p-3 text-foreground/90`}>
          {`${description ? `Task: ${description}\n` : ""}${agent ? `Agent: ${agent}\n` : ""}Instructions:\n${prompt}`}
        </Text>
      );
    } else if (isWriteTool(tool) && content) {
      body = <HighlightedCode language={getLanguageFromExtension(writeTarget) ?? "text"} code={content} style={FILE_CODE_BOX} wrap />;
    } else {
      body = <Text class={`${POPUP_TEXT} p-3 text-foreground/90`}>{formatInputForDisplay(input, tool ?? "")}</Text>;
    }
    return (
      <View testID={props.testID} class="-mx-3 border-b border-edge-muted p-4">
        <Text class="mb-2 px-3 text-[14px] leading-[22px] font-medium text-muted-foreground">{heading}</Text>
        <View class="mx-3 rounded-xl bg-oc-tile">{body}</View>
      </View>
    );
  };
}

function ReadContent(props: { popup: ToolPopupContent }) {
  return () => {
    const parsed = parseReadToolOutput(props.popup.content);
    const input = readInputSchema.parse(props.popup.metadata?.input);
    const offset = input.offset ?? 0;
    const filePath = input.file_path ?? input.filePath ?? input.path ?? "read-output";
    const language = props.popup.language || getLanguageFromExtension(filePath) || "text";
    const readLines: ReadLine[] = parsed.lines;
    const explicit = readLines.some((line) => line.lineNumber !== null);
    const lines: CodeLine[] = [];
    let next = offset;
    for (const line of readLines) {
      if (line.lineNumber !== null) next = line.lineNumber;
      const fallback = parsed.type === "file" && !explicit && line.lineNumber === null && !line.isInfo;
      const effective = line.lineNumber ?? (fallback ? next + 1 : null);
      if (effective !== null) next = effective;
      lines.push({ text: line.text, lineNumber: effective, isInfo: line.isInfo });
    }
    return <VirtualizedCodeBlock lines={lines} language={language} maxHeight="70vh" />;
  };
}

function PreformattedFallback(props: { content: string }) {
  return (
    <View class="rounded-xl bg-tile-inset p-2">
      <Text class="font-mono text-[12px] leading-[18px]">{props.content}</Text>
    </View>
  );
}

function OutputContent(props: { popup: ToolPopupContent; isMobile: boolean; testID?: string }) {
  return () => {
    const content = props.popup.content;
    const tool = toolNameOf(props.popup);
    if (tool === "grep") return renderGrepOutput(content, props.isMobile) ?? <PreformattedFallback content={content} />;
    if (tool === "glob") return renderGlobOutput(content, props.isMobile) ?? <PreformattedFallback content={content} />;
    if (isSubagentTool(tool) || tool === "reasoning") {
      return (
        <View class={tool === "reasoning" ? "text-muted-foreground" : ""}>
          <InChatText.Provider value={false}>
            <SimpleMarkdownRenderer content={content} singleTilde={false} variant="tool" />
          </InChatText.Provider>
        </View>
      );
    }
    if (tool === "web-search" || tool === "websearch" || tool === "search_web") {
      return renderWebSearchOutput(content) ?? <HighlightedCode language="text" code={content} style={OUTPUT_CODE_BOX} codeStyle={POPUP_CODE} wrap />;
    }
    if (tool === "read") return <ReadContent popup={props.popup} />;
    if (tryParseJsonOutput(content).isJson) return <JsonTreeView testID={part(props.testID, "tree")} jsonString={content} initiallyExpandedDepth={3} maxHeight={Math.round(windowSize().height * 0.7)} />;
    return <HighlightedCode language={props.popup.language || "text"} code={content} style={OUTPUT_CODE_BOX} codeStyle={POPUP_CODE} wrap />;
  };
}

export function ToolOutputDialog(props: ToolOutputDialogProps) {
  const defaultDiffViewMode = (): DiffViewMode => (useUIStore((state) => state.diffLayoutPreference) === "side-by-side" ? "side-by-side" : "unified");
  const diffViewMode = signal<DiffViewMode>(untracked(defaultDiffViewMode));
  effect(() => {
    const opened = props.popup.open ? props.popup.title : null;
    if (opened === null) return;
    diffViewMode.set(defaultDiffViewMode());
  });
  const shown = computed(() => props.popup.open);
  const picture = computed(() => Boolean(props.popup.image));
  const phoneLayout = computed(() => {
    const { width, height } = windowSize();
    return props.isMobile && !(platform.os === "ios" && platform.idiom === "pad") && Math.min(width, height) < TABLET_LAYOUT_MIN_SHORT_SIDE_PX;
  });
  const place = createGalleryPlace();
  effect(() => {
    if (!shown()) place.opens(undefined);
  });
  effect(() => {
    if (shown() && !picture()) return registerBackLayer(() => props.onOpenChange(false));
  });

  return () => {
    if (picture() && phoneLayout()) return untracked(() => (
      <ImagePreviewPhone
        popup={props.popup}
        place={place}
        onOpenChange={props.onOpenChange}
        onOpenChangeComplete={props.onOpenChangeComplete}
        downloadImage={props.downloadImage}
        testID={props.testID}
      />
    ));
    if (picture()) return untracked(() => (
      <ImagePreviewCard
        popup={props.popup}
        place={place}
        onOpenChange={props.onOpenChange}
        onOpenChangeComplete={props.onOpenChangeComplete}
        downloadImage={props.downloadImage}
        isMobile={props.isMobile}
        testID={props.testID}
      />
    ));
    const popup = props.popup;
    const preview: PreviewProps = {
      popup,
      onOpenChange: props.onOpenChange,
      isMobile: props.isMobile,
      onOpenChangeComplete: props.onOpenChangeComplete,
      testID: props.testID,
    };
    if (popup.mermaid) return <MermaidPreviewDialog {...preview} runtimeFetch={props.runtimeFetch} />;
    if (popup.document) return <DocumentPreviewDialog {...preview} />;

    const toolName = toolNameOf(popup) ?? null;
    const input = inputOf(popup);
    return (
      <Dialog open={popup.open} onOpenChange={props.onOpenChange}>
        <DialogContent
          testID={props.testID}
          accessibilityLabel={popup.title}
          closeClass={props.isMobile ? "top-1.5 end-1" : "end-4"}
          class={cx("min-h-0 flex-col gap-1 overflow-hidden px-4 pb-4 pt-3", props.isMobile ? "w-[95%] max-w-[95%]" : "max-w-5xl")}
        >
          <View class="shrink-0 pb-1">
            <View class="flex-row items-start gap-2 text-[14px] leading-[20px] font-semibold text-foreground">
              {toolName ? getToolIcon(toolName, useGuestToolPresentation(toolName)) : <Icon name="tools" class="h-3.5 w-3.5 shrink-0 text-foreground" />}
              <Text testID={part(props.testID, "title")} class="flex-1 leading-tight">
                {popup.title}
              </Text>
              {popup.isDiff ? <DiffViewToggle mode={diffViewMode()} onModeChange={(mode: DiffViewMode) => diffViewMode.set(mode)} className="me-8 shrink-0" /> : null}
            </View>
          </View>
          <View class="min-h-0 flex-1 overflow-hidden rounded-xl bg-oc-tile">
            <ScrollableOverlay frameTestID={part(props.testID, "scroll")} outerClass={`h-full max-h-[${Math.round(windowSize().height * 0.75)}px]`} class="px-3 pe-4" disableHorizontal>
              {input ? <InputSection testID={part(props.testID, "input")} tool={toolName ?? undefined} input={input} /> : null}
              {popup.isDiff ? (
                <HighlightedCode testID={part(props.testID, "diff")} language="diff" code={popup.content || ""} style={FILE_CODE_BOX} wrap />
              ) : popup.content ? (
                <View testID={part(props.testID, "output")} class="p-4">
                  <OutputContent popup={popup} isMobile={props.isMobile} testID={props.testID} />
                </View>
              ) : (
                <View testID={part(props.testID, "empty")} class="p-8 text-muted-foreground">
                  <Text class="mb-2 text-[14px] leading-[20px]">{t("chat.toolOutputDialog.commandCompleted")}</Text>
                  <Text class="text-[12.5px] leading-[18px]">{t("chat.toolOutputDialog.noOutputProduced")}</Text>
                </View>
              )}
            </ScrollableOverlay>
          </View>
        </DialogContent>
      </Dialog>
    );
  };
}

export default ToolOutputDialog;

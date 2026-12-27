import { cleanup, computed, effect, Overlay, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent, Point, ViewRef } from "nsh";
import type { EditorProps, EditorRef } from "nsh/base";

import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileNavigationMask } from "@/components/views/files/view/useFileNavigation";
import type { useFileDraft, useFileSaving } from "@/components/views/files/view/useFileSaving";
import { editorCodeLineHeight } from "@/lib/editorCodeMetrics";
import { useUIStore } from "@/stores/useUIStore";

import type { t as translate } from "../lib/i18n";
import type { useFileEditor, useFileEditorExtensions } from "../ported/components/views/files/view/useFileEditorExtensions";
import type { useFileMobileKeyboard } from "../ported/components/views/files/view/useFileMobileKeyboard";
import { select } from "../state/bind";
import { cx, INTERFACE_FONT_CLASS } from "./class-names";
import type { BlockWidgetDef } from "./code-mirror-editor/code-mirror-editor";
import { createStickyScopes } from "./code-mirror-editor/sticky-scopes";
import { covers, DocumentSymbolsPanel } from "./document-symbols-panel";
import type { DocumentSymbol } from "./document-symbols-panel";
import { FilePositionEditor } from "./file-position-editor";
import { Icon } from "./icon";
import type { useFileComments } from "./use-file-comments";

export type RenderFileSourceEditorArgs = {
  draft: Pick<ReturnType<typeof useFileDraft>, "draftContent">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "editDraft">;
  editor: Pick<ReturnType<typeof useFileEditor>, "editorWrapperRef" | "fileEditorKeymap" | "isSearchOpen" | "isSymbolsOpen" | "setEditorViewReadyNonce" | "setIsSearchOpen" | "setIsSymbolsOpen"> & Partial<Pick<ReturnType<typeof useFileEditor>, "symbolsToggleRef">> & {
    editorViewRef: { current: EditorRef | null };
    editorFocusProps?: { onFocusIn: () => void; onFocusOut: () => void };
  };
  fileComments: Pick<ReturnType<typeof useFileComments>, "editingDraftId" | "lineSelection" | "onLineNumberSelectionChange">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "filePositionKey" | "loadedFilePath">;
  fileEditorExtensions: Pick<ReturnType<typeof useFileEditorExtensions>, "editorExtensions"> & {
    applyGitBaseline: (view: EditorRef) => void;
  };
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canEdit">;
  filePreviewRendering: { blockWidgets: readonly BlockWidgetDef[] };
  onPressOutsideComment?: () => void;
  mobileKeyboard?: Pick<ReturnType<typeof useFileMobileKeyboard>, "nudgeEditorSelectionAboveKeyboard">;
  navigationMask: Pick<ReturnType<typeof useFileNavigationMask>, "shouldMaskEditorForPendingNavigation">;
  isMobile: boolean;
  t: typeof translate;
  visible: boolean;
  markDetachableEditor?: () => () => void;
  testID?: string;
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);
const SOURCE_EDITOR_CLASSES = {
  gutter: "border-r border-interactive-border bg-syntax-background",
  lineNumber: "text-muted-foreground",
} satisfies NonNullable<EditorProps["classes"]>;
const SOURCE_EDITOR_STYLES = {
  gutter: { paddingLeft: 0, paddingRight: 2 },
  content: { paddingLeft: 4, paddingRight: 2, paddingVertical: 4 },
} satisfies NonNullable<EditorProps["styles"]>;
const FOLD_GUTTER_WIDTH = 14;
const TAP_SLOP = 10;
const CODE_MIRROR_BRACKET_COLORS = { matching: "#328c8252", unmatched: "#bb555544" };

function DetachableEditorMarker(props: { mark?: () => () => void }) {
  effect(() => props.mark?.());
  return null;
}

function CommentBlock(props: { blocks: Set<ViewRef>; onHeight: (height: number) => void; children: BlockContent }) {
  let own: ViewRef | null = null;
  const keep = (view: ViewRef | null) => {
    if (own) props.blocks.delete(own);
    own = view;
    if (view) props.blocks.add(view);
  };
  cleanup(() => keep(null));
  return <View ref={keep} onLayout={({ bounds }) => props.onHeight(bounds.size.height)} class={`w-full shrink-0 ${INTERFACE_FONT_CLASS}`}>{props.children}</View>;
}

let symbolReader: typeof import("./code-mirror-editor/file-symbols") | undefined;
const loadSymbolReader = async () => (symbolReader ??= await import("./code-mirror-editor/file-symbols"));

type BlockContent = ReturnType<BlockWidgetDef["content"]>;

const readyFor = new WeakMap<object, string>();

export function renderFileSourceEditor(args: RenderFileSourceEditorArgs) {
  return <FileSourceEditor args={() => args} />;
}

export function FileSourceEditor(props: { args: () => RenderFileSourceEditorArgs }) {
  const a = () => props.args();
  const masked = () => a().navigationMask.shouldMaskEditorForPendingNavigation;
  const options = () => a().fileEditorExtensions.editorExtensions;
  const fontSize = () => options().fontSize ?? 12;
  const filePositionKey = untracked(() => a().fileDocument.filePositionKey);
  const vimMappings = select(useUIStore, (state) => state.fileEditorVimMappings);
  let own: EditorRef | null = null;
  const stickyScopes = createStickyScopes({
    path: () => a().isMobile ? null : a().fileDocument.loadedFilePath,
    text: () => a().draft.draftContent,
  });
  const isSymbolsOpen = computed(() => a().editor.isSymbolsOpen);
  const symbols = signal<DocumentSymbol[] | null>(null);
  let reading = 0;
  const readSymbols = async (text: string, path: string | null) => {
    const turn = ++reading;
    symbols.set(null);
    try {
      const { readFileSymbols } = symbolReader ?? await loadSymbolReader();
      const read = path ? readFileSymbols(text, path) : [];
      const found = Array.isArray(read) ? read : await read;
      if (turn === reading) symbols.set(found);
    } catch (error) {
      console.error("[files] Could not read the file's symbols", error);
      if (turn === reading) a().editor.setIsSymbolsOpen(false);
    }
  };
  effect(() => {
    if (!a().isMobile) loadSymbolReader().catch(() => undefined);
  });
  effect(() => {
    if (!isSymbolsOpen()) {
      reading += 1;
      return;
    }
    untracked(() => { void readSymbols(a().draft.draftContent, a().fileDocument.loadedFilePath); });
  });
  cleanup(() => { reading += 1; });

  const lineRange = computed(() => {
    const range = a().fileComments.lineSelection;
    return range && { start: Math.min(range.start, range.end), end: Math.max(range.start, range.end) };
  });
  const commentBlocks = new Set<ViewRef>();
  const blockHeights = signal<ReadonlyMap<string, number>>(new Map());
  const measured = (id: string, height: number) => {
    if (height > 0 && untracked(blockHeights).get(id) !== height) blockHeights.set(new Map(untracked(blockHeights)).set(id, height));
  };
  const blockWidgets = computed(() => a().filePreviewRendering.blockWidgets.map((widget): BlockWidgetDef => ({
    ...widget,
    get height() { return blockHeights().get(widget.id) ?? widget.height; },
    content: (onCommentFocus, lineRange) => <CommentBlock blocks={commentBlocks} onHeight={(height) => measured(widget.id, height)}>{widget.content(onCommentFocus, lineRange)}</CommentBlock>,
  })));
  const commentOpen = computed(() => a().fileComments.lineSelection !== null || a().fileComments.editingDraftId !== null);
  const onLineNumbers = async (x: number) => {
    const editor = own;
    if (!editor) return false;
    const { start } = await editor.visibleRange();
    const at = { line: start.line, column: 0 };
    const [[text], scrolled] = await Promise.all([editor.rangeBounds({ start: at, end: at }), editor.scrollOffset()]);
    return Boolean(text) && x < text.pageBounds.origin.x + scrolled.x - SOURCE_EDITOR_STYLES.content.paddingLeft - SOURCE_EDITOR_STYLES.gutter.paddingRight - FOLD_GUTTER_WIDTH;
  };
  const keepsComment = async (at: Point) => {
    const inside = await Promise.all([onLineNumbers(at.x).catch(() => false), ...[...commentBlocks].map((block) => covers(block, at))]);
    return inside.includes(true);
  };
  const pressedElsewhere = async ({ pagePosition }: { pagePosition: Point }) => {
    if (!await covers(a().editor.editorWrapperRef.current, pagePosition)) a().onPressOutsideComment?.();
  };
  let press: { at: Point; keeps: Promise<boolean> } | null = null;
  const pressStart = ({ pageX: x, pageY: y, touches }: GestureResponderEvent) => {
    press = commentOpen() && touches.length < 2 ? { at: { x, y }, keeps: keepsComment({ x, y }) } : null;
  };
  const pressEnd = async ({ pageX, pageY, pointerType }: GestureResponderEvent) => {
    const ended = press;
    press = null;
    if (!ended || (pointerType !== "mouse" && Math.hypot(pageX - ended.at.x, pageY - ended.at.y) > TAP_SLOP)) return;
    if (!await ended.keeps) a().onPressOutsideComment?.();
  };
  return (
    <View
      testID={a().testID}
      ref={(node: ViewRef | null) => { a().editor.editorWrapperRef.current = node; }}
      {...a().editor.editorFocusProps}
      onTouchStartCapture={pressStart}
      onTouchEndCapture={(event) => void pressEnd(event)}
      onTouchCancelCapture={() => { press = null; }}
      class={cx("relative h-full", masked() && "overflow-hidden")}
    >
      <DocumentSymbolsPanel
        testID={sub(a().testID, "symbols")}
        open={isSymbolsOpen()}
        symbols={symbols()}
        toggles={() => [a().editor.symbolsToggleRef?.current]}
        onOpenChange={(open) => a().editor.setIsSymbolsOpen(open)}
        onSelectSymbol={(symbol) => {
          const { editorViewRef } = a().editor;
          const editor = editorViewRef.current;
          if (!editor) return;
          void editor.offsetToPosition(symbol.from).then((position) => {
            if (editorViewRef.current !== editor) return;
            editor.setSelections([{ anchor: position, head: position }]);
            editor.revealPosition(position, true);
          });
        }}
        onFocusEditor={() => a().editor.editorViewRef.current?.focus()}
      />
      <View class={cx("h-full", masked() && "opacity-0")} accessibilityElementsHidden={masked()}>
        <DetachableEditorMarker mark={a().markDetachableEditor} />
        <FilePositionEditor
          testID={sub(a().testID, "editor")}
          positionKey={filePositionKey}
          detached={!a().visible}
          value={a().draft.draftContent}
          onChange={(next: string) => {
            options().onUserEdit?.();
            a().fileSaving.editDraft(next);
          }}
          readOnly={!a().fileKinds.canEdit}
          fontSize={fontSize()}
          lineHeight={editorCodeLineHeight(fontSize())}
          lineNumberMinWidth={42}
          fileChangeGutter
          foldGutterWidth={FOLD_GUTTER_WIDTH}
          classes={SOURCE_EDITOR_CLASSES}
          styles={SOURCE_EDITOR_STYLES}
          language={options().language ?? undefined}
          markdownLook="file"
          softWrap={options().softWrap}
          autoClose={options().autoClose}
          indentGuides={options().indentGuides}
          folding={options().folding}
          highlightOccurrences
          stickyScopes={stickyScopes()}
          altBlockSelection={!a().isMobile}
          vimMode={a().editor.fileEditorKeymap === "vim"}
          vimMappings={vimMappings()}
          path={a().fileDocument.loadedFilePath ?? undefined}
          bracketColors={CODE_MIRROR_BRACKET_COLORS}
          decorations={options().decorations}
          diagnostics={options().diagnostics}
          gitHunks={options().gitHunks}
          onDefinitionRequest={options().onDefinitionRequest}
          className="h-full"
          compactSearch={a().isMobile}
          blockWidgets={blockWidgets()}
          lineNumberSelection={lineRange()}
          onLineNumberSelectionChange={(event) => a().fileComments.onLineNumberSelectionChange(event)}
          onViewReady={(view: EditorRef) => {
            own = view;
            const { editor, fileEditorExtensions, mobileKeyboard } = a();
            editor.editorViewRef.current = view;
            fileEditorExtensions.applyGitBaseline(view);
            if (readyFor.get(editor.editorViewRef) !== filePositionKey) {
              readyFor.set(editor.editorViewRef, filePositionKey);
              editor.setEditorViewReadyNonce((value: number) => value + 1);
            }
            const nudge = mobileKeyboard?.nudgeEditorSelectionAboveKeyboard;
            if (nudge) requestAnimationFrame(() => nudge(view));
          }}
          onViewDestroy={() => {
            const { editor } = a();
            if (editor.editorViewRef.current !== own) return;
            editor.editorViewRef.current = null;
            requestAnimationFrame(() => {
              if (editor.editorViewRef.current !== null || readyFor.get(editor.editorViewRef) === undefined) return;
              readyFor.delete(editor.editorViewRef);
              editor.setEditorViewReadyNonce((value: number) => value + 1);
            });
          }}
          enableSearch
          searchOpen={a().editor.isSearchOpen}
          onSearchOpenChange={(open: boolean) => a().editor.setIsSearchOpen(open)}
          highlightLines={lineRange() ?? undefined}
        />
      </View>
      {commentOpen() ? <Overlay onPressOutside={(event) => void pressedElsewhere(event)} class="pointer-events-none size-0" /> : null}
      {masked() ? (
        <View testID={sub(a().testID, "mask")} class="pointer-events-none absolute inset-0 items-center justify-center bg-background">
          <View class="flex-row items-center gap-2 text-[14px] leading-[20px] text-muted-foreground">
            <Icon name="loader-4" class="size-4 animate-spin" />
            <Text>{a().t("filesView.state.openingFileAtChange")}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

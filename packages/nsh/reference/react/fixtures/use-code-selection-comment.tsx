import { EditorSelection, EditorState } from "@codemirror/state";
import { drawSelection, EditorView } from "@codemirror/view";
import { OpenCode } from "@opencode/client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useCodeSelectionComment } from "@/components/comments/useCodeSelectionComment";
import { AttachedOverlayScrollbar } from "@/components/ui/AttachedOverlayScrollbar";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { loadEmojiTable } from "@/lib/emoji/shortcodes";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useInputStore } from "@/sync/input-store";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import {
  codeSelectionCases, selectionActions, selectionAnchor, selectionDocument, selectionDraftTarget,
  selectionFilePath, selectionFixtureSize, selectionFrame, selectionTestID,
} from "../../../src/ui/use-code-selection-comment.states";

const directory = selectionDraftTarget.directory;
const sdk = OpenCode.make({
  baseUrl: "http://comments.test",
  fetch: () => new Promise<Response>(() => undefined),
});
type State = (typeof codeSelectionCases)[number];
type Action = (typeof selectionActions)[number]["id"];

function SelectionCase({ state, index }: { state: State; index: number }) {
  const { label, locale, t, setLocale } = useI18n();
  const [scope, setScope] = useState("visible");
  const [filePath, setFilePath] = useState(() => selectionFilePath(state));
  const { extension, menu } = useCodeSelectionComment({ filePath, scope });
  const id = selectionTestID(state.id);
  const frame = selectionFrame(state, index);
  const anchor = selectionAnchor(state, index);
  const editor = useRef<EditorView | null>(null);
  const editorHost = useRef<HTMLDivElement>(null);
  const frameHost = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const displacement = useRef(0);

  useLayoutEffect(() => {
    if (!editorHost.current) return;
    const view = new EditorView({
      parent: editorHost.current,
      doc: state.id === "open" ? `${selectionDocument}${"\n".repeat(12)}` : state.document ?? selectionDocument,
      extensions: [
        extension, drawSelection(), EditorState.allowMultipleSelections.of(true),
        EditorView.theme({
          "&": { height: "64px" },
          ".cm-scroller": { overflow: "auto" },
          ".cm-line": { visibility: "hidden" },
        }),
        EditorView.contentAttributes.of({ tabindex: "-1" }),
      ],
    });
    editor.current = view;
    if (state.id === "open") setScroller(view.scrollDOM);
    const firstShown = view.state.doc.line(2).from;
    const lastShown = view.state.doc.line(3).to;
    Object.defineProperties(view, {
      coordsAtPos: {
        value: (pos: number) => {
          let y = anchor.y + 8 + displacement.current;
          if (state.unanchored) y -= 140;
          if (state.scrolled && pos < firstShown) y -= 140;
          if (state.scrolled && pos > lastShown) y += 140;
          return new DOMRect(anchor.x, y, 0, 12);
        },
      },
      posAtCoords: { value: () => firstShown },
    });
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [extension, state, anchor.x, anchor.y]);

  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    if (!state.unfocused) view.focus();
    view.dispatch({ selection: EditorSelection.create(state.ranges.map(([from, to]) => EditorSelection.range(from, to))) });
  }, [state]);

  useLayoutEffect(() => {
    let popup: HTMLDivElement | undefined;
    let opened = false;
    let filled = false;
    const tag = () => {
      frameHost.current?.querySelector('[data-overlay-scrollbar-thumb="vertical"]')?.setAttribute("data-testid", `${id}-scrollbar`);
      if (!popup?.isConnected) {
        popup = [...document.body.children].find((node): node is HTMLDivElement =>
          node instanceof HTMLDivElement
          && node.style.left === `${anchor.x}px`
          && node.style.top === `${anchor.y}px`
          && node.querySelector("button[title]") !== null);
      }
      if (!popup) return;
      popup.dir = state.direction ?? "ltr";
      const trigger = popup.querySelector<HTMLButtonElement>("button[title]");
      if (trigger) {
        trigger.dataset.testid = `${id}-comment`;
        trigger.parentElement?.setAttribute("data-testid", id);
        if (state.open && !opened) {
          opened = true;
          trigger.click();
        }
      }
      const field = popup.querySelector("textarea");
      if (!field) return;
      popup.querySelector("[data-comment-input] > div")?.setAttribute("data-testid", id);
      field.dataset.testid = `${id}-input`;
      const [cancel, save] = popup.querySelectorAll<HTMLButtonElement>("button[aria-label]");
      if (cancel && !cancel.disabled) cancel.dataset.testid = `${id}-cancel`;
      else cancel?.removeAttribute("data-testid");
      if (save) save.dataset.testid = `${id}-attach`;
      if (document.activeElement === field) {
        const suggestion = [...document.querySelectorAll(".oc-inline-picker .cursor-pointer")]
          .find((option) => option.textContent === "😄:smile:");
        suggestion?.setAttribute("data-testid", `${id}-suggestion`);
      }
      if (state.text && !filled) {
        filled = true;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, state.text);
        field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    tag();
    return () => observer.disconnect();
  }, [anchor.x, anchor.y, id, state]);

  const act = (action: Action) => {
    if (action === "scope") setScope("hidden");
    if (action === "file") setFilePath("src/b.ts");
    const view = editor.current;
    if (!view) return;
    if (action === "move" || action === "refresh" || action === "remove") {
      if (action !== "remove") displacement.current = 16;
      const end = view.state.doc.length;
      const firstLineEnd = view.state.doc.line(1).to + 1;
      if (action === "move") view.dispatch({ changes: { from: 0, to: firstLineEnd } });
      if (action === "refresh") view.dispatch({ changes: { from: 0, to: end, insert: view.state.sliceDoc(firstLineEnd) } });
      if (action === "remove") {
        view.dispatch({ changes: { from: 0, to: end, insert: "function greet(name) {\n" } });
      }
    }
  };
  return (
    <div ref={frameHost} data-testid={`${id}-frame`} dir={state.direction ?? "ltr"} style={{ position: "absolute", ...frame }}>
      {(state.id === "open" || state.id === "narrow") && (
        <div className="absolute top-0 flex gap-1">
          {selectionActions.filter((action) => state.id === "open"
            ? action.id === "scope" || action.id === "file" || action.id === "outside"
            : action.id !== "scope" && action.id !== "file" && action.id !== "outside").map((action) => (
            <Button key={action.id} data-testid={`${id}-${action.id}`} size="xs" variant="ghost" onClick={() => act(action.id)}>
              {t(action.label)}
            </Button>
          ))}
        </div>
      )}
      {state.id === "open" && (
        <div className="pointer-events-none absolute inset-x-0 top-[54px] h-16">
          <AttachedOverlayScrollbar scroller={scroller} disableHorizontal />
        </div>
      )}
      {state.id === "rtl" && (
        <Button data-testid={`${id}-${locale === "ar" ? "translated" : "language"}`} size="xs" variant="ghost" className="absolute -top-3 end-0" onClick={() => void setLocale("ar")}>
          {label("ar")}
        </Button>
      )}
      <div ref={editorHost} aria-hidden="true" style={{ position: "absolute", top: 54, width: frame.width, opacity: 0, pointerEvents: "none" }} />
      {menu}
    </div>
  );
}

function Cases() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const previousAddress = useInputStore.getState().composerAddress;
    const previous = useInlineCommentDraftStore.getState();
    const oldMobile = useUIStore.getState().isMobile;
    const oldShowScrollbars = useUIStore.getState().alwaysShowScrollbars;
    useInputStore.setState({ composerAddress: { inline: selectionDraftTarget, attachments: null } });
    useInlineCommentDraftStore.setState({
      drafts: {},
      addDraft: (target, draft, options) => draft.text === "keep me" ? null : previous.addDraft(target, draft, options),
    });
    useUIStore.setState({ isMobile: false, alwaysShowScrollbars: true });
    void loadEmojiTable();
    setReady(true);
    return () => {
      useInputStore.setState({ composerAddress: previousAddress });
      useInlineCommentDraftStore.setState({ drafts: previous.drafts, addDraft: previous.addDraft });
      useUIStore.setState({ isMobile: oldMobile, alwaysShowScrollbars: oldShowScrollbars });
    };
  }, []);
  return (
    <div style={{ position: "relative", ...selectionFixtureSize }}>
      <style>{"#fixture { display: block; width: max-content; margin: 0 auto 0 0; }"}</style>
      {ready && codeSelectionCases.map((state, index) => <SelectionCase key={state.id} state={state} index={index} />)}
      <Toaster />
    </div>
  );
}

export function CodeSelectionCommentFixture() {
  return (
    <I18nProvider>
      <SyncProvider sdk={sdk} directory={directory}>
        <Cases />
      </SyncProvider>
    </I18nProvider>
  );
}

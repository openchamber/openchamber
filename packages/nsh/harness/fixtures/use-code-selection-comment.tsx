import type { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { cleanup, host, signal, untracked, View } from "nsh";

import { label, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { useUIStore } from "@/stores/useUIStore";
import { OverlayScroll } from "../../src/ui/overlay-scrollbar/overlay-scrollbar";
import { Toaster } from "../../src/ui/sonner";
import { useCodeSelectionComment } from "../../src/ui/use-code-selection-comment";
import type { CodeSelectionComments, CodeSelectionCommentSnapshot } from "../../src/ui/use-code-selection-comment";
import {
  codeSelectionCases, selectionActions, selectionAnchor, selectionDraftTarget, selectionFilePath,
  selectionFixtureSize, selectionFrame, selectionTestID,
} from "../../src/ui/use-code-selection-comment.states";
import { probe } from "../probe";

type State = (typeof codeSelectionCases)[number];
type Action = (typeof selectionActions)[number]["id"];

function SelectionCase(props: { state: State; index: number }) {
  const { state, index } = props;
  const id = selectionTestID(state.id);
  const filePath = signal(selectionFilePath(state));
  const anchor = selectionAnchor(state, index);
  const path = untracked(filePath);
  const initial = path && state.quote ? {
    filePath: path, quote: state.quote, anchor: state.unanchored ? null : anchor,
    commentMode: state.open ?? false, highlightRects: null,
  } : null;
  const scope = signal("visible");
  const snapshot = signal<CodeSelectionCommentSnapshot | null>(null);
  let attachment: { notify: () => void } | undefined;
  let hasText = false;
  let firstAttach = true;
  const publish = (next: CodeSelectionCommentSnapshot | null) => {
    snapshot.set(next);
    attachment?.notify();
  };
  const extension = { reportSelection: publish };
  const comments: CodeSelectionComments & { extension: typeof extension } = {
    extension,
    attach(_path, onChange) {
      const current = { notify: onChange };
      attachment = current;
      publish(firstAttach ? initial : null);
      firstAttach = false;
      return () => {
        if (attachment === current) {
          attachment = undefined;
          snapshot.set(null);
        }
      };
    },
    getSnapshot: () => untracked(snapshot),
    setMenu() {},
    setHasCommentText(text) {
      hasText = text;
      if (text && host.params.moveAfterTyping === state.id) setTimeout(() => act("move"), 200);
    },
    openComment() {
      const current = untracked(snapshot);
      if (!current || current.commentMode) return;
      probe(`${id}-opened`)();
      publish({ ...current, commentMode: true });
    },
    hide() {
      hasText = false;
      publish(null);
    },
  };
  const addDraft: ReturnType<typeof useInlineCommentDraftStore.getState>["addDraft"] = (address, draft) => {
    probe(`${id}-attach`)();
    probe(`${id}-draft:${JSON.stringify({ address, draft })}`)();
    return state.refuseSave ? null : `${id}-draft`;
  };
  const selection = useCodeSelectionComment({
    get scope() { return scope(); },
    get filePath() { return filePath(); },
    comments,
    menuProps: {
      testID: id,
      drafts: { target: () => selectionDraftTarget, add: addDraft },
      onFocusChatInput: probe(`${id}-focus-chat`),
    },
  });

  const act = (action: Action) => {
    if (action === "scope") scope.set("hidden");
    if (action === "file") filePath.set("src/b.ts");
    if (action === "outside" && !hasText) comments.hide();
    if (action === "move" || action === "refresh") {
      const current = untracked(snapshot);
      if (current) selection.extension?.reportSelection({ ...current, anchor: { ...anchor, y: anchor.y + 16 } });
    }
  };
  return (
    <View testID={`${id}-frame`} class="absolute" style={{ ...selectionFrame(state, index), direction: state.direction ?? "ltr" }}>
      {(state.id === "open" || state.id === "narrow") && (
        <View class="absolute top-0 flex-row gap-1">
          {selectionActions.filter((action) => state.id === "open"
            ? action.id === "scope" || action.id === "file" || action.id === "outside"
            : action.id !== "scope" && action.id !== "file" && action.id !== "outside").map((action) => (
            <Button testID={`${id}-${action.id}`} size="xs" variant="ghost" label={t(action.label)} onPress={() => act(action.id)} />
          ))}
        </View>
      )}
      {state.id === "open" && (
        <View class="absolute end-0 top-[54px] h-16 w-4">
          <OverlayScroll thumbTestID={`${id}-scrollbar`} class="h-full">
            <View class="h-[280px]" />
          </OverlayScroll>
        </View>
      )}
      {state.id === "rtl" && (
        <Button testID={`${id}-${locale() === "ar" ? "translated" : "language"}`} size="xs" variant="ghost" class="absolute -top-3 end-0" label={label("ar")} onPress={() => void showLocale("ar")} />
      )}
      {selection.menu}
    </View>
  );
}

export function CodeSelectionCommentFixture() {
  const previous = useUIStore.getState().alwaysShowScrollbars;
  useUIStore.setState({ alwaysShowScrollbars: true });
  cleanup(() => useUIStore.setState({ alwaysShowScrollbars: previous }));
  return (
    <View testID="fixture" class="relative bg-background text-foreground antialiased" style={selectionFixtureSize}>
      {codeSelectionCases.map((state, index) => <SelectionCase state={state} index={index} />)}
      <Toaster closeLabel={t("dialog.common.actions.close")} />
    </View>
  );
}

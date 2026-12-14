import { computed, host, signal, Text, View } from "nsh";

import { DiffCommentsContext } from "../../src/ui/diff-comments";
import type { CommentLines, DiffCommentsHost } from "../../src/ui/diff-comments";
import { PierreDiffViewer } from "../../src/ui/pierre-diff-viewer";
import { HUNK_ACTION_ANCHORS, pierreDiffViewerStates } from "../../src/ui/pierre-diff-viewer.states";
import { probe } from "../probe";

const commentsHost: DiffCommentsHost = () => {
  const selection = signal<CommentLines | null>(null);
  const commentText = signal("");
  const cancelComment = () => {
    selection.set(null);
    commentText.set("");
  };
  return computed(() => ({
    drafts: [],
    selection: selection(),
    editingDraftId: null,
    commentText: commentText(),
    review: null,
    reviewUnavailable: false,
    reviewItems: [],
    reviewField: undefined,
    excerptOf: () => null,
    setCommentText: (text) => commentText.set(text),
    selectLines: (range) => {
      selection.set(range);
      return true;
    },
    saveComment: (text, range) => {
      probe(`comment:${text}:${range?.start}-${range?.end}:${range?.side}`)();
      cancelComment();
      return true;
    },
    cancelComment,
    startEdit: () => undefined,
    deleteDraft: () => undefined,
  }));
};

function CommentsFixture() {
  const state = pierreDiffViewerStates[0];
  const fileName = signal("example.ts");
  return (
    <DiffCommentsContext.Provider value={commentsHost}>
      <View testID="fixture" class="self-start bg-background p-4" style={{ width: 560, height: 400 }}>
        <View testID="switch-comment-file" class="h-6 shrink-0" onPress={() => fileName.set("other.ts")} />
        <View class="min-h-0 flex-1">
          <PierreDiffViewer testID="pierre-diff-comments" original={state?.original ?? ""} modified={state?.modified ?? ""} language="typescript" fileName={fileName()} renderSideBySide={false} />
        </View>
      </View>
    </DiffCommentsContext.Provider>
  );
}

export function PierreDiffViewerFixture() {
  if (host.params.comments) return <CommentsFixture />;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pierreDiffViewerStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <PierreDiffViewer
            testID={state.id}
            original={state.original}
            modified={state.modified}
            language="typescript"
            fileName="example.ts"
            renderSideBySide={state.renderSideBySide}
            wrapLines={state.wrapLines}
            layout={state.layout}
            hideWhitespace={state.hideWhitespace}
            enableComments={false}
            hunkActions={state.hunkActions ? {
              anchors: HUNK_ACTION_ANCHORS,
              render: (index, revealed) => (
                <View
                  testID={`${state.id}-hunk-action-${index}`}
                  role="button"
                  class={`h-5 justify-center rounded bg-muted px-1.5 ${revealed ? "opacity-100" : "opacity-0"}`}
                  onPress={probe(`${state.id}:hunk-action:${index}`)}
                >
                  <Text class="text-[12px] leading-[16px] text-foreground">Revert</Text>
                </View>
              ),
            } : undefined}
            ref={(handle) => {
              if (!handle || state.id !== "pierre-diff-viewer-gaps") return;
              const reveal = ([line, ...rest]: number[], tries: number) => {
                if (line === undefined) return;
                if (handle.scrollToLine({ lineNumber: line, side: "additions" })) {
                  probe(`scrolled:gaps:${line}`)();
                  reveal(rest, 120);
                } else if (tries > 0) {
                  setTimeout(() => reveal([line, ...rest], tries - 1), 16);
                }
              };
              setTimeout(() => {
                handle.setFindHighlights([
                  { lineNumber: 20, side: "additions", spanStart: 8, spanLength: 3 },
                  { lineNumber: 20, side: "additions", spanStart: 12, spanLength: 9 },
                ], 0);
                reveal(host.params.findMarks ? [20] : [20, 30, 35], 120);
              }, 0);
            }}
          />
        </View>
      ))}
    </View>
  );
}

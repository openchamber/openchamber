import { host, View } from "nsh";

import { CodeSelectionCommentMenu } from "../../src/ui/code-selection-comment-menu";
import type { CodeSelectionCommentSource, CodeSelectionShown } from "../../src/ui/code-selection-comment-menu";
import { CODE_SELECTION_FRAME, codeSelectionStateOf } from "../../src/ui/code-selection-comment-menu.states";
import { probe } from "../probe";

export function CodeSelectionCommentMenuFixture() {
  const state = codeSelectionStateOf(String(host.params.state ?? ""));
  let current: CodeSelectionShown | null = state.shown;
  const listeners = new Set<() => void>();
  const publish = (next: CodeSelectionShown | null) => {
    current = next;
    for (const listener of listeners) listener();
  };
  const added = probe(`${state.id}-draft`);
  const focused = probe(`${state.id}-focus`);
  const comments: CodeSelectionCommentSource = {
    attach: (_filePath, notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    getSnapshot: () => current,
    setHasCommentText: () => undefined,
    openComment: () => {
      if (current) publish({ ...current, commentMode: true });
    },
    hide: () => publish(null),
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...CODE_SELECTION_FRAME, direction: state.direction }}>
      <CodeSelectionCommentMenu
        testID={state.id}
        comments={comments}
        filePath={state.shown.filePath}
        drafts={{
          target: () => ({ directory: "/work/app", sessionKey: "ses_1" }),
          add: () => {
            added();
            return "draft-1";
          },
        }}
        onFocusChatInput={focused}
      />
    </View>
  );
}

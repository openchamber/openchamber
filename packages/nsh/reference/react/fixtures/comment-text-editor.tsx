import { useState } from "react";

import { CommentTextEditor } from "@/components/comments/CommentTextEditor";
import { useCommentImagePaste } from "@/components/comments/useCommentImagePaste";
import { I18nProvider } from "@/lib/i18n";

import { commentTextEditorStates } from "../../../src/ui/comment-text-editor.states";
import type { CommentTextEditorState } from "../../../src/ui/comment-text-editor.states";
import { Tagger } from "./tag";

function Editor({ state }: { state: CommentTextEditorState }) {
  const [value, setValue] = useState(state.props.value);
  const imagePaste = useCommentImagePaste();
  return (
    <CommentTextEditor
      {...state.props}
      value={value}
      imagePaste={imagePaste}
      onChange={setValue}
      onSubmit={() => undefined}
      onCancel={() => undefined}
      onBlur={() => undefined}
    />
  );
}

function tag(root: HTMLElement) {
  for (const { id } of commentTextEditorStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const editor = frame?.firstElementChild;
    if (!editor) continue;
    editor.setAttribute("data-testid", id);
    editor.querySelector('[data-chat-input="comment"]')?.setAttribute("data-testid", `${id}-field`);
  }
}

export function CommentTextEditorFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {commentTextEditorStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex" }}>
            <Editor state={state} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}

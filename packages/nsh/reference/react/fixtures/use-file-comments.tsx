import * as React from "react";

import { useFileComments } from "@/components/views/files/view/useFileComments";
import { I18nProvider } from "@/lib/i18n";

import { useFileCommentsStates } from "../../../src/ui/use-file-comments.states";
import type { UseFileCommentsState } from "../../../src/ui/use-file-comments.states";

const BUTTON = "flex h-6 w-fit items-center justify-center rounded bg-muted px-2 text-[12.5px] leading-[18px] text-foreground";

const noop = () => undefined;

type Params = Parameters<typeof useFileComments>[0];

function FileCommentsProbe({ id, state }: { id: string; state: UseFileCommentsState["props"] }) {
  const editorViewRef = React.useRef<Params["editor"]["editorViewRef"]["current"]>(null);
  const pendingPathMoveRef = React.useRef<Params["fileDocument"]["pendingPathMoveRef"]["current"]>(null);
  const comments = useFileComments({
    draft: { setDraftContent: noop, setIsSaving: noop },
    editor: { editorViewRef },
    fileDocument: {
      fileContent: state.content,
      fileLoading: state.loading,
      loadedFilePath: state.path,
      pendingPathMoveRef,
    },
    tabs: { selectedFile: state.path ? { name: state.path.split("/").pop() ?? state.path, path: state.path, type: "file" as const } : null },
    isMobile: false,
    visible: true,
  });
  React.useEffect(() => {
    if (state.selection) comments.setLineSelection(state.selection);
    if (state.text) comments.setCommentText(state.text);
  }, []);
  const range = comments.lineSelection;
  return (
    <div data-testid={id} className="flex flex-col gap-2 text-[12.5px] leading-[18px]">
      <div data-testid={`${id}-path`} className="break-words text-muted-foreground">{state.path ?? "no file"}</div>
      <div data-testid={`${id}-selection`} className="text-foreground">{range ? `${range.start}-${range.end}` : "none"}</div>
      <div data-testid={`${id}-text`} className="break-words text-foreground">{comments.commentText || "no text"}</div>
      <div data-testid={`${id}-drafts`} className="text-muted-foreground">{`${comments.filesLineDrafts.length} drafts`}</div>
      <button type="button" data-testid={`${id}-select`} className={BUTTON} onClick={() => comments.setLineSelection({ start: 5, end: 3 })}>
        Select lines
      </button>
      <button type="button" data-testid={`${id}-type`} className={BUTTON} onClick={() => comments.setCommentText("Looks wrong")}>
        Type comment
      </button>
      <button type="button" data-testid={`${id}-save`} className={BUTTON} onClick={() => comments.handleSaveComment("Looks wrong")}>
        Save comment
      </button>
      <button type="button" data-testid={`${id}-cancel`} className={BUTTON} onClick={() => comments.cancel()}>
        Cancel comment
      </button>
      {comments.wholeFileCommentPanel}
    </div>
  );
}

export function UseFileCommentsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {useFileCommentsStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <FileCommentsProbe id={id} state={props} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

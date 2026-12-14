import type { ViewRef } from "nsh";

import { CodeSelectionCommentMenu } from "./code-selection-comment-menu";

export type CodeSelectionQuote = {
  from: number;
  to: number;
  code: string;
  startLine: number;
  endLine: number;
};

export type CodeSelectionCommentSnapshot = {
  filePath: string;
  quote: CodeSelectionQuote;
  anchor: { x: number; y: number } | null;
  commentMode: boolean;
  highlightRects: readonly { left: number; top: number; width: number; height: number }[] | null;
};

export type CodeSelectionComments = {
  attach: (filePath: string | null, notify: () => void) => () => void;
  getSnapshot: () => CodeSelectionCommentSnapshot | null;
  setMenu: (view: ViewRef | null) => void;
  setHasCommentText: (hasText: boolean) => void;
  openComment: () => void;
  hide: () => void;
};

type Props<Extension> = {
  filePath: string | null;
  scope: string;
  comments?: CodeSelectionComments & { readonly extension?: Extension };
  menuProps?: Omit<Parameters<typeof CodeSelectionCommentMenu>[0], "comments" | "filePath">;
};

export function useCodeSelectionComment<Extension = undefined>(props: Props<Extension>) {
  const menu = (
    <Each of={props.comments ? [{ scope: props.scope, comments: props.comments }] : []} key={(entry) => entry.scope}>
      {(entry) => (
        <CodeSelectionCommentMenu {...props.menuProps} comments={entry().comments} filePath={props.filePath} />
      )}
    </Each>
  );
  return {
    get extension() {
      return props.comments?.extension;
    },
    menu,
  };
}

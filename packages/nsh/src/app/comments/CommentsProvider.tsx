import type { JSX } from "nsh";

import { DiffCommentsContext } from "../../ui/diff-comments";
import { CommentDirectoryContext, InlineCommentsContext } from "../../ui/inline-comments";
import { diffCommentsHost } from "./diff-comments-host";
import { commentDirectoryHost, inlineCommentsHost } from "./inline-comments-host";

export function CommentsProvider(props: { children: JSX.Element }) {
  return (
    <InlineCommentsContext.Provider value={inlineCommentsHost}>
      <CommentDirectoryContext.Provider value={commentDirectoryHost}>
        <DiffCommentsContext.Provider value={diffCommentsHost}>{props.children}</DiffCommentsContext.Provider>
      </CommentDirectoryContext.Provider>
    </InlineCommentsContext.Provider>
  );
}

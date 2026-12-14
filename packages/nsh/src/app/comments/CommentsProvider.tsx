import type { JSX } from "nsh";

import { DiffCommentsContext } from "../../ui/diff-comments";
import { InlineCommentsContext } from "../../ui/inline-comments";
import { diffCommentsHost } from "./diff-comments-host";
import { inlineCommentsHost } from "./inline-comments-host";

export function CommentsProvider(props: { children: JSX.Element }) {
  return (
    <InlineCommentsContext.Provider value={inlineCommentsHost}>
      <DiffCommentsContext.Provider value={diffCommentsHost}>{props.children}</DiffCommentsContext.Provider>
    </InlineCommentsContext.Provider>
  );
}

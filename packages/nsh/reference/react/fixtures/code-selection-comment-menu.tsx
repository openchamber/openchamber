import * as React from "react";

import { CodeSelectionCommentMenu } from "@/components/comments/CodeSelectionCommentMenu";
import { CodeSelectionComments } from "@/components/comments/codeSelectionComments";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { CODE_SELECTION_FRAME, codeSelectionStateOf } from "../../../src/ui/code-selection-comment-menu.states";
import { PortalsInFixture } from "./portals";

const state = codeSelectionStateOf(new URLSearchParams(window.location.search).get("state"));

const comments = new CodeSelectionComments();
Object.assign(comments, {
  state: {
    ...state.shown,
    highlightRects: state.shown.highlightRects?.map((rect) => new DOMRect(rect.left, rect.top, rect.width, rect.height)) ?? null,
  },
  setMenu: (menu: HTMLElement | null) => menu?.querySelector("button")?.setAttribute("data-testid", `${state.id}-comment`),
});

export function CodeSelectionCommentMenuFixture() {
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div dir={state.direction} style={CODE_SELECTION_FRAME}>
          <CodeSelectionCommentMenu comments={comments} filePath={state.shown.filePath} />
        </div>
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}

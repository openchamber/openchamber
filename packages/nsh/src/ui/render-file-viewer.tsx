import { View } from "nsh";
import type { JSX } from "nsh";

import type { FilePreviewRendering } from "./use-file-preview-rendering";

export type RenderFileViewerArgs = {
  commentPanel: JSX.Element;
  content: JSX.Element;
  discardDialog: JSX.Element;
  extensionNotice: JSX.Element;
  hasFile: boolean;
  isLargeFile: boolean;
  previewScroller: FilePreviewRendering["setMainPreviewScroller"];
  toolbar: JSX.Element;
  testID?: string;
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

/**
 * React's renderFileViewer: the discard dialog, the toolbar row (only with a file), the whole-file
 * comment panel, the extension notice, and the content filling the rest.
 *
 * React wraps the content in a ScrollableOverlay and hands its scroller to `previewScroller`.
 * Every NSH file content scrolls itself (the source editor and the code view are `nsh/base`
 * editors, the markdown preview takes `setMainMarkdownScroller`), and a scroll view around them
 * would give them an unbounded height, so the content sits in a plain flex box and
 * `previewScroller` is not attached. That wrapper also kept its 6 px scrollbar gutter
 * (`.overlay-scrollbar-wrapper`), so the content box takes the same end padding in its place:
 * without it the markdown preview's 12 px inner padding leaves a frame 6 px wider than React's
 * and wraps text a word later. `isLargeFile` only switched off CSS scroll anchoring
 * (`[overflow-anchor:none]`), which NSH does not have; both stay in the arguments for React's
 * signature.
 */
export type FileViewerShellProps = {
  commentPanel: () => JSX.Element;
  content: () => JSX.Element;
  discardDialog: () => JSX.Element;
  extensionNotice: () => JSX.Element;
  hasFile: () => boolean;
  toolbar: () => JSX.Element;
  testID?: string;
};

export function FileViewerShell(props: FileViewerShellProps) {
  return (
    <View testID={props.testID} class="relative h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      {props.discardDialog()}
      <View class="shrink-0 flex-col">
        {props.hasFile() ? (
          <View testID={sub(props.testID, "toolbar")} class="h-9 min-w-0 shrink-0 flex-row items-center border-t border-edge-muted px-2">
            {props.toolbar()}
          </View>
        ) : null}
      </View>
      {props.commentPanel()}
      {props.extensionNotice()}
      <View testID={sub(props.testID, "content")} class="relative min-h-0 min-w-0 flex-1 pe-[6px]">
        {props.content()}
      </View>
    </View>
  );
}

export function renderFileViewer(args: RenderFileViewerArgs) {
  return (
    <FileViewerShell
      commentPanel={() => args.commentPanel}
      content={() => args.content}
      discardDialog={() => args.discardDialog}
      extensionNotice={() => args.extensionNotice}
      hasFile={() => args.hasFile}
      toolbar={() => args.toolbar}
      testID={args.testID}
    />
  );
}

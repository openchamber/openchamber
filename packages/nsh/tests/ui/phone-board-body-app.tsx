import "../../src/host/install";

import { host, mount, View } from "nsh";

import { referenceBrowserView } from "../../src/ui/reference-browser.states";
import { MobileSourceBoard } from "../../src/ui/source-board-view";
import type { SourceBoardBrowser } from "../../src/ui/source-board-view";

const status = String(host.params.status ?? "");
const idle = { status: "idle" } as const;

function Board() {
  const view = referenceBrowserView({ isMobile: true, items: [] });
  // SAFETY: the board's list, search and tabs read only what the view holds, and no item is open.
  const browser = { ...view, list: { ...view.list, status, error: status === "error" ? "no answer" : null }, previewItem: null, previewKey: null, mobilePreviewKey: null } as SourceBoardBrowser;
  return (
    <View class="h-[844px] w-[390px] text-[16px] leading-[1.5]">
      <MobileSourceBoard testID="board" open onLeave={() => undefined} onClose={() => undefined} repositoryTabs={{ term: "pullRequest", discussions: true }}
        active={{ scopeKey: "board", tab: "repository", browser, preview: { item: null, directory: null, pullStatus: idle, trackerDetail: idle, repositoryDetail: idle, now: 0 } }} />
    </View>
  );
}

mount(() => <Board />);

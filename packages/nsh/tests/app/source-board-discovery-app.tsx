import "../../src/host/install";

import { mount, View } from "nsh";

import { SourceBoardView } from "../../src/ui/source-board-view";
import { workspace } from "../../src/ui/source-board-view.states";

const board = (status: "ready" | "failed" | "pending") => (
  <View class="relative h-[240px] w-full">
    <SourceBoardView testID={status} open projects={[workspace]} project={workspace}
      repository={{ status, root: null, directory: null, repositories: [], all: false, allAvailable: false, choosable: false }}
    />
  </View>
);

mount(() => <View class="flex-col">{board("ready")}{board("failed")}{board("pending")}</View>);

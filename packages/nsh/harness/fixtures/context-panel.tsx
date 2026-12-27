import { host, signal, View } from "nsh";

import { tabTexts } from "../../src/app/context-panel/panel-state";
import { ContextPanel } from "../../src/ui/context-panel";
import { contextPanelStates } from "../../src/ui/context-panel.states";
import { DiffViewIcon } from "../../src/ui/diff-icon";
import { FileTypeIcon } from "../../src/ui/file-type-icon";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

function PanelCase(props: { state: (typeof contextPanelStates)[number] }) {
  const state = props.state;
  const open = signal(state.open);
  const tabs = signal(state.tabs);
  const selected = signal(state.tabs[0]?.id);
  const tree = signal(true);
  const editor = signal(true);
  const expanded = signal(false);
  const size = signal(state.zone === "bottom" ? 320 : 420);
  const current = () => tabs().find((tab) => tab.id === selected()) ?? tabs()[0];
  const closeTabs = (ids: string[]) => {
    const next = tabs().filter((tab) => !ids.includes(tab.id));
    tabs.set(next);
    if (!next.length) open.set(false);
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
      <ContextPanel
        testID={state.id}
        zone={state.zone}
        variant={state.variant ?? (host.params.contextWindow === "true" ? "side" : undefined)}
        open={open()}
        expanded={expanded()}
        size={size()}
        availableSize={state.zone === "bottom" ? state.height : 840}
        activeTab={current()}
        directoryKey={state.directory}
        effectiveDirectory={state.directory}
        layoutDirection={state.direction}
        modeIcon={current()?.mode === "diff" ? <DiffViewIcon class="size-3.5" /> : current()?.mode === "git" ? <Icon name="git-branch" class="size-3.5" /> : null}
        tabs={tabs().map((tab, index) => ({
          tab,
          item: {
            ...tabTexts(tabs(), state.directory, new Map(), { guests: [], surfaces: [] }, null)[index],
            icon: tab.mode === "browser" ? <Icon name="global" class="size-3.5" /> : tab.targetPath ? <FileTypeIcon filePath={tab.targetPath} className="size-3.5" /> : null,
          },
        }))}
        fileVisibility={{
          tree: tree(),
          editor: Boolean(current()?.targetPath) && (editor() || !tree()),
          treeSide: "left",
          treeWidth: 280,
          hasEditorFile: tabs().some((tab) => tab.mode === "file" && Boolean(tab.targetPath)),
        }}
        onClose={() => {
          probe(`${state.id}:close`)();
          open.set(false);
        }}
        onCloseTabs={closeTabs}
        onSelectTab={(id) => {
          probe(`${state.id}:select:${id}`)();
          selected.set(id);
        }}
        onToggleFileTree={() => {
          probe(`${state.id}:tree`)();
          tree.set(!tree());
        }}
        onToggleFileEditor={() => editor.set(!editor())}
        onToggleExpanded={() => expanded.set(!expanded())}
        onDetach={probe(`${state.id}:detach`)}
        onResizeEnd={(value) => size.set(value)}
      />
    </View>
  );
}

export function ContextPanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {contextPanelStates.map((state) => <PanelCase state={state} />)}
    </View>
  );
}

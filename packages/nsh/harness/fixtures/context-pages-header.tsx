import { cleanup, host, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { select } from "../../src/state/bind";
import { ContextPagesHeader } from "../../src/ui/context-pages-header";
import {
  contextPagesHeaderChild,
  contextPagesHeaderFixtureTab,
  contextPagesHeaderLocale,
  contextPagesHeadersFor,
} from "../../src/ui/context-pages-header.states";
import type { ContextPagesHeaderState } from "../../src/ui/context-pages-header.states";
import { probe } from "../probe";

function HeaderRow({ state }: { state: ContextPagesHeaderState }) {
  const tab = select(useUIStore, (store) => contextPagesHeaderFixtureTab(store, state.props));
  return (
    <View testID={`${state.id}-frame`} class="h-10 flex-row items-stretch" style={{ width: state.width, direction: state.direction }}>
      <ContextPagesHeader tab={tab()} directoryKey={state.props.directoryKey} testID={state.id}>
        <View testID={state.width >= 384 || state.props.tab?.mode !== "pages" ? `${state.id}-child` : undefined} class="min-w-0 flex-1 flex-row items-center">
          <Text class="text-[13.5px] leading-[20px] text-foreground">{contextPagesHeaderChild}</Text>
        </View>
      </ContextPagesHeader>
    </View>
  );
}

export function ContextPagesHeaderFixture() {
  const states = contextPagesHeadersFor(String(host.params.unit ?? ""));
  const language = states[0]?.locale ?? contextPagesHeaderLocale;
  void showLocale(language);
  const { openContextPanelTab, contextPanelByDirectory, contextSurfaceZones } = useUIStore.getState();
  useUIStore.setState({
    contextPanelByDirectory: {},
    contextSurfaceZones: {},
    openContextPanelTab: (directory, tab, options) => {
      probe("context-pages-header-back")();
      probe(`context-pages-header-back:${directory}:${tab.mode}:${tab.targetPath ?? ""}`)();
      openContextPanelTab(directory, tab, options);
    },
  });
  cleanup(() => useUIStore.setState({ openContextPanelTab, contextPanelByDirectory, contextSurfaceZones }));

  return () => locale() === language ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <HeaderRow state={state} />)}
    </View>
  ) : null;
}

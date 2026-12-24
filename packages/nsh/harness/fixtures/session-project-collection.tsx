import { signal, Text, View } from "nsh";

import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";

import { Button } from "../../src/ui/button";
import { SessionProjectCollection } from "../../src/ui/session-project-collection";
import type { SessionProjectCollectionScroller } from "../../src/ui/session-project-collection";
import { collectionScrollerActions, projectCollectionActions, projectCollectionModel, projectCollectionStates, projectCollectionTopology, projectCollectionView } from "../../src/ui/session-project-collection.states";
import type { ProjectCollectionState } from "../../src/ui/session-project-collection.states";
import { probe } from "../probe";

export function SessionProjectCollectionFixture() {
  const state = signal<ProjectCollectionState>("visible");
  const fresh = signal(0);
  const select = (next: ProjectCollectionState) => {
    state.set(next);
    if (next === "hidden") fresh.set(fresh() + 1);
  };
  const note = (value: string) => probe(value)();
  const renderList = (list: SessionProjectCollectionScroller) => (
    <View testID="collection-render-list" class="gap-2 p-2">
      {list.view.hasSessionSearchQuery ? list.model.searchEmptyState : list.model.sectionsForRender.length ? list.model.sectionsForRender.map(({ project, groups }) => (
        <View>
          <Button testID={`collection-project-${project.id}`} variant="ghost" size="sm" onPress={() => list.actions.toggleProject(project.id)}><Text>{project.label}</Text></Button>
          {groups.flatMap((group) => group.sessions.map(({ session }) => <Text testID={`collection-session-${session.id}`}>{session.title}</Text>))}
        </View>
      )) : list.model.emptyState}
    </View>
  );
  return (
    <View testID="fixture" class="self-start gap-2 bg-background p-4">
      <View class="flex-row flex-wrap gap-1">
        {projectCollectionStates.map((item) => <Button testID={`collection-state-${item}`} variant="ghost" size="xs" onPress={() => select(item)}><Text>{item}</Text></Button>)}
        <Button testID="collection-selection" variant="ghost" size="xs" onPress={() => useSessionMultiSelectStore.getState().toggleMode()}><Text>selection</Text></Button>
      </View>
      <View testID="collection-frame" style={{ width: state() === "rtl" ? 210 : 340, height: 310, direction: state() === "rtl" ? "rtl" : "ltr" }}>
        <Each of={[fresh()]} key={(key) => key}>{() => (
          <SessionProjectCollection testID="collection-mounted" topology={projectCollectionTopology(state())}
            view={{ ...projectCollectionView(state()), emptyState: <Text>No fixture sessions</Text>, searchEmptyState: <Text>No matching fixture sessions</Text>,
              onSearchStatusChange: (status) => note(`status:${status.kind}`), onSearchMatchCountChange: (count) => note(`count:${count}`),
              renderList: state() === "default" ? undefined : renderList }}
            actions={{ ...projectCollectionActions, projectViewActions: { ...projectCollectionActions.projectViewActions, toggleProject: (id) => note(`toggle:${id}`) } }}
            model={projectCollectionModel(state())} scrollerActions={collectionScrollerActions}
            connectVisibleCollection={() => { note("mount"); return () => note("unmount"); }}
            holdProjectOrder={(order) => note(`hold:${order?.join(",") ?? "released"}`)}
          />
        )}</Each>
      </View>
    </View>
  );
}

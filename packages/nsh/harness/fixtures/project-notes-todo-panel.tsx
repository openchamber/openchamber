import { cleanup, host, signal, View } from "nsh";

import { createProjectIdFromPath } from "@/lib/projectId";
import { useUIStore } from "@/stores/useUIStore";

import { ProjectNotesTodoPanel } from "../../src/ui/project-notes-todo-panel";
import { knowledgeMemory, knowledgeState, nextNote } from "../../src/ui/project-notes-todo-panel.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

export function ProjectNotesTodoPanelFixture() {
  const state = knowledgeState(String(host.params.state ?? ""));
  const data = signal(state.data);
  const visible = signal(state.visible);
  const { projectContextTab, projectKnowledgePlanRequest, isMobile, agentMemoryFeatureAvailable, agentMemoryToolEnabled } = useUIStore.getState();
  useUIStore.setState({
    projectContextTab: state.tab,
    projectKnowledgePlanRequest: state.requestedPlan && state.project ? { projectContextId: createProjectIdFromPath(state.project.path), planId: state.requestedPlan } : null,
    isMobile: state.mobile, agentMemoryFeatureAvailable: state.memory, agentMemoryToolEnabled: state.memory,
  });
  cleanup(() => useUIStore.setState({ projectContextTab, projectKnowledgePlanRequest, isMobile, agentMemoryFeatureAvailable, agentMemoryToolEnabled }));
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View class="h-[520px]" style={{ width: state.width }}>
        <ProjectNotesTodoPanel testID={state.id} projectRef={state.project} visible={visible()} contextEntry={data()}
          observe={(project) => { probe(`observe:${project.path}`)(); return probe(`unobserve:${project.path}`); }}
          memoryDisabledByServer={state.memoryDisabled} projectMemory={state.memory ? [knowledgeMemory] : []}
          focusEntry={({ section, id }) => probe(`return:${section}:${id}`)()}
          saveTodos={async (project, todos, change) => {
            probe(`save:${project.path}:${JSON.stringify(change)}`)();
            data.set({ ...data(), todos });
            return true;
          }} />
      </View>
      <Button testID={`${state.id}-visibility`} size="sm" variant="ghost" label="Toggle panel visibility" onPress={() => visible.set(!visible())} />
      <Button testID={`${state.id}-peer`} size="sm" variant="ghost" label="Apply peer update" onPress={() => {
        const current = data();
        data.set({ ...current, notes: [...current.notes.map((note) => note.id === "peer" ? { ...note, body: "Peer edit", updatedAt: 3 } : note), nextNote], todos: current.todos.map((todo) => todo.id === "todo-open" ? { ...todo, completed: true } : todo) });
      }} />
    </View>
  );
}

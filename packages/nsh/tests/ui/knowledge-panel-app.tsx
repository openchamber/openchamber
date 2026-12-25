import { mount, signal, View } from "nsh";

import type { ProjectNote, ProjectTodoItem } from "@/lib/projectContextApi";
import { EMPTY_PROJECT_CONTEXT_ENTRY } from "@/stores/useProjectContextStore";
import { useUIStore } from "@/stores/useUIStore";

import "../../src/host/install";
import { Button } from "../../src/ui/button";
import { ProjectNotesTodoPanel } from "../../src/ui/project-notes-todo-panel";

const note: ProjectNote = { id: "kept", body: "Kept note\n\nIts second line", createdAt: 1, updatedAt: 1, source: "manual", pinned: false };
const todo = (id: string, text: string): ProjectTodoItem => ({ id, text, completed: false, createdAt: 1 });

useUIStore.setState({ projectContextTab: "todos" });

function App() {
  const project = signal({ id: "one", path: "/one" });
  const todos = signal([todo("first", "write the tests")]);
  return (
    <View class="h-[560px] w-[560px] bg-background">
      <View class="flex-row gap-1">
        <Button label="Agent adds" onPress={() => todos.set([...todos(), todo("second", "from the agent")])} />
        <Button label="Same project again" onPress={() => project.set({ ...project() })} />
        <Button label="Other project" onPress={() => project.set({ id: "two", path: "/two" })} />
        <Button label="Show notes" onPress={() => useUIStore.getState().setProjectContextTab("notes")} />
        <Button label="First project" onPress={() => project.set({ id: "one", path: "/one" })} />
      </View>
      <View class="min-h-0 flex-1">
        <ProjectNotesTodoPanel testID="knowledge" visible projectRef={project()} projectLabel="One"
          contextEntry={{ ...EMPTY_PROJECT_CONTEXT_ENTRY, notes: [note], todos: todos(), loaded: true }}
          saveTodos={async (_project, next) => { todos.set(next); return true; }} />
      </View>
    </View>
  );
}

mount(App);

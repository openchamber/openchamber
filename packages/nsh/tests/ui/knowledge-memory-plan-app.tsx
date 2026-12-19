import { mount, View } from "nsh";

import type { AgentMemoryEntry } from "@/lib/agentMemoryApi";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from "@/stores/useProjectContextStore";
import { useUIStore } from "@/stores/useUIStore";

import "../../src/host/install";
import { ProjectNotesTodoPanel } from "../../src/ui/project-notes-todo-panel";
import { SavedPlanView } from "../../src/ui/saved-plan-view";

const project = { id: "project", path: "/repo" };
const entry: AgentMemoryEntry = { id: "m1", title: "Release cadence", body: "Ship on Fridays.", type: "fact", createdAt: 1, updatedAt: 1 };
const note = { id: "n1", body: "Release checklist", source: "manual" as const, pinned: false, createdAt: 1, updatedAt: 1 };
const plan = { id: "p1", title: "Release plan", file: "release.md", pinned: false, createdAt: 1, progress: { done: 0, total: 1 } };
useUIStore.setState({ projectContextTab: "memory", agentMemoryFeatureAvailable: true, agentMemoryToolEnabled: true });
useProjectContextStore.setState({ entries: { [resolveProjectContextId(project)]: { ...EMPTY_PROJECT_CONTEXT_ENTRY, plans: [plan], loaded: true } } });

function App() {
  return (
    <View class="flex-1 flex-row bg-background">
      <View class="h-[520px] w-[420px]">
        <ProjectNotesTodoPanel testID="panel" projectRef={project}
          contextEntry={{ notes: [note], todos: [], plans: [plan], sharedPlansDir: null, sharedPlansError: null, notesTodosStore: null, loading: false, loaded: true, error: null }}
          memoryActions={{ memory: { global: [], project: [entry], globalFailed: false, projectFailed: false, tidyReady: false, error: null, dream: { global: null, project: null } } }} />
      </View>
      <View class="h-[520px] w-[420px]">
        <SavedPlanView testID="plan" savedProjectPlan={{ projectRef: project, planId: "missing" }} />
      </View>
    </View>
  );
}

mount(App);

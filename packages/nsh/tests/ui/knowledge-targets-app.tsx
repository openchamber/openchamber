import { effect, mount, signal, Storage, Text, untracked, View, windowSize } from "nsh";

import type { AgentMemoryEntry } from "@/lib/agentMemoryApi";
import { EMPTY_PROJECT_CONTEXT_ENTRY } from "@/stores/useProjectContextStore";
import { useUIStore } from "@/stores/useUIStore";

import "../../src/host/install";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { PlanView } from "../../src/ui/plan-view";
import { ProjectNotesTodoPanel } from "../../src/ui/project-notes-todo-panel";
import { Toaster } from "../../src/ui/sonner";

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem("calls", JSON.stringify(calls));
};
const memory = (id: string, title: string): AgentMemoryEntry => ({ id, title, body: "Body", type: "fact", createdAt: 1, updatedAt: 1 });
const projects = { one: { id: "one", path: "/one" }, two: { id: "two", path: "/two" } };

useUIStore.setState({ projectContextTab: "memory", agentMemoryFeatureAvailable: true, agentMemoryToolEnabled: true });

function App() {
  const shown = signal<"one" | "two">("one");
  const server = signal("first");
  const pinWaits = signal(false);
  let finishPin: ((done: boolean) => void) | undefined;
  effect(() => {
    if (windowSize().width !== 1200) return;
    untracked(() => switchRuntimeEndpoint({ apiBaseUrl: "http://other.invalid", runtimeKey: "other" }));
    server.set("other");
  });
  return (
    <View class="h-[700px] w-[1300px] bg-background">
      <View class="flex-row gap-1">
        <Button label="Other project" onPress={() => shown.set("two")} />
        <Text>{`Server ${server()}`}</Text>
        <Text>{pinWaits() ? "Pin waits" : "No pin"}</Text>
        <Button label="Fail the pin" onPress={() => finishPin?.(false)} />
      </View>
      <View class="h-[380px]">
        <ProjectNotesTodoPanel testID="panel" visible projectRef={projects[shown()]}
          contextEntry={{
            ...EMPTY_PROJECT_CONTEXT_ENTRY, loaded: true, error: `error of ${shown()}`,
            notes: [{ id: `note-${shown()}`, body: "Release", source: "manual", pinned: false, createdAt: 1, updatedAt: 1 }],
            plans: [{ id: `plan-${shown()}`, title: `Plan ${shown()}`, file: "plan.md", pinned: false, createdAt: 1 }],
          }}
          noteActions={{
            getProjectError: (project) => `error of ${project.id}`,
            saveNoteBody: async (project, id, body) => { call(`note:${project.id}:${id}:${body}`); return true; },
          }}
          toggleSessionPin={() => new Promise((resolve) => { finishPin = resolve; pinWaits.set(true); })}
          memoryActions={{
            memory: { global: [memory("global", "Everywhere")], project: [memory(`memory-${shown()}`, `Memory ${shown()}`)], globalFailed: false, projectFailed: false, tidyReady: false, error: null, dream: { global: null, project: null } },
            saveEntry: async (scope, projectPath, id, patch) => { call(`memory:${scope}:${projectPath}:${id}:${patch.body}`); return true; },
          }} />
      </View>
      <View class="min-h-0 flex-1">
        <PlanView testID="document" defaultMode="edit" savedProjectPlan={{ projectRef: projects[shown()], planId: "plan" }}
          document={{ status: "ready", key: shown(), raw: `# ${shown()}\n\nStep`, path: null }}
          savePlan={((writer) => async (target, text) => call(`plan:${writer}:${target.projectRef.id}:${text.split("\n")[0]}`))(shown())} />
      </View>
      <Toaster />
    </View>
  );
}

mount(App);

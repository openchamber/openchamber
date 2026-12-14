import type { AgentMemoryEntry } from "@/lib/agentMemoryApi";
import type { ProjectNote, ProjectRef } from "@/lib/projectContextApi";
import type { KnowledgeContext, KnowledgeTab } from "./project-notes-todo-panel";

export const knowledgeProject: ProjectRef = { id: "fixture", path: "/work/fixture" };
export const peerNote: ProjectNote = { id: "peer", body: "Peer note — Перевірка", source: "manual", pinned: false, createdAt: 1, updatedAt: 1 };
export const nextNote: ProjectNote = { ...peerNote, id: "peer-new", body: "A peer added a note", createdAt: 3, updatedAt: 3 };
export const knowledgeMemory: AgentMemoryEntry = { id: "memory-1", title: "Preference", body: "Concise release notes", type: "preference", createdAt: 10, updatedAt: 10 };
export const knowledgeTodos = [
  { id: "todo-open", text: "Write the release blurb", completed: false, createdAt: 1 },
  { id: "todo-done", text: "Verify the build", completed: true, createdAt: 2 },
];
const loaded: KnowledgeContext = {
  notes: [peerNote, { ...peerNote, id: "other", body: "Release checklist" }],
  todos: knowledgeTodos,
  plans: [{ id: "plan-1", file: "release.md", title: "Ship this update", createdAt: 1, pinned: false }],
  sharedPlansDir: null, sharedPlansError: null, notesTodosStore: "local", loading: false, loaded: true, error: null,
};
const empty: KnowledgeContext = { ...loaded, notes: [], todos: [], plans: [] };

type State = { id: string; width: number; rtl: boolean; mobile: boolean; tab: KnowledgeTab; project: ProjectRef | null; data: KnowledgeContext; memory: boolean; memoryDisabled: boolean; visible: boolean; requestedPlan?: string };
const state = (id: string, options: Partial<State> = {}): State => ({ id: `project-notes-todo-panel-${id}`, width: 550, rtl: false, mobile: false, tab: "notes", project: knowledgeProject, data: loaded, memory: false, memoryDisabled: false, visible: true, ...options });
export const knowledgeStates = [
  state("base"), state("no-project", { project: null }), state("loading", { data: { ...empty, loaded: false, loading: true } }),
  state("empty", { data: empty }), state("initial-error", { data: { ...empty, error: "offline", loaded: false } }),
  state("stale-error", { data: { ...loaded, error: "offline", sharedPlansError: "Could not read shared plans" } }),
  state("todos", { tab: "todos" }), state("todos-loading", { tab: "todos", data: { ...empty, loading: true, loaded: false } }),
  state("plans", { tab: "plans" }), state("plans-wide", { tab: "plans", width: 1110 }), state("open-plan", { tab: "plans", requestedPlan: "plan-1" }),
  state("open-plan-wide", { tab: "plans", width: 1110, requestedPlan: "plan-1" }), state("notes-wide", { width: 1110 }),
  state("memory", { tab: "memory", memory: true }), state("memory-disabled", { tab: "memory", memory: true, memoryDisabled: true }),
  state("hidden", { visible: false }), state("narrow", { width: 300, mobile: true, memory: true }), state("rtl", { rtl: true }),
];
export const knowledgeState = (id: string) => knowledgeStates.find((item) => item.id === id) ?? knowledgeStates[0];

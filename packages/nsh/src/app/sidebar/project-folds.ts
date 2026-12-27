import { cleanup, effect, signal, untracked, type Accessor } from "nsh";
import { z } from "zod";

import { updateDesktopSettings } from "@/lib/persistence";
import { getRuntimeKey, isTransientRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { select } from "../../state/bind";

const STORAGE_KEY = "oc.sessions.projectCollapse";
const PENDING_STORAGE_KEY = "oc.sessions.projectCollapse.pending";

type Choices = { bulk: boolean | null; byProject: ReadonlyMap<string, boolean> };
const NO_CHOICES: Choices = { bulk: null, byProject: new Map() };

const foldedSchema = z.array(z.string());
const choicesSchema = z.object({ bulk: z.boolean().nullable(), byProject: z.array(z.tuple([z.string(), z.boolean()])) });

const read = <T>(key: string, schema: z.ZodType<T>): T | null => {
  try {
    const raw = getDeferredSafeStorage().getItem(key);
    return raw ? schema.safeParse(JSON.parse(raw)).data ?? null : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: z.infer<typeof foldedSchema> | z.infer<typeof choicesSchema>): void => {
  try {
    getDeferredSafeStorage().setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
};

const pendingKey = (runtimeKey = untracked(getRuntimeKey)) => `${PENDING_STORAGE_KEY}:${encodeURIComponent(runtimeKey)}`;
const readFolded = (): Set<string> => new Set(read(STORAGE_KEY, foldedSchema) ?? []);
const readChoices = (): Choices => {
  const stored = read(pendingKey(), choicesSchema);
  return stored ? { bulk: stored.bulk, byProject: new Map(stored.byProject) } : NO_CHOICES;
};

const withSaved = (kept: ReadonlySet<string>): Set<string> => {
  const { projects } = useProjectsStore.getState();
  const next = new Set(kept);
  for (const { id, sidebarCollapsed } of projects) {
    if (sidebarCollapsed) next.add(id);
    else next.delete(id);
  }
  return next;
};

export type FoldableProject = { id: string };

export function projectFolds(projects: Accessor<readonly FoldableProject[]>) {
  const folded = signal<Set<string>>(new Set());
  let awaitingServer = false;
  let choices = NO_CHOICES;

  const allIds = () => [...useProjectsStore.getState().projects, ...untracked(projects)].map(({ id }) => id);
  const start = () => {
    awaitingServer = !useProjectsStore.getState().hasServerSnapshot;
    folded.set(awaitingServer ? readFolded() : withSaved(readFolded()));
    choices = awaitingServer ? readChoices() : NO_CHOICES;
    if (!awaitingServer) getDeferredSafeStorage().removeItem(pendingKey());
  };
  const remember = (next: Choices) => {
    if (!awaitingServer) return;
    choices = next;
    write(pendingKey(), { bulk: next.bulk, byProject: [...next.byProject] });
  };
  const save = (next: ReadonlySet<string>) => {
    write(STORAGE_KEY, [...next]);
    if (awaitingServer) return;
    const saved = useProjectsStore.getState().projects.map((project) => (
      project.sidebarCollapsed === next.has(project.id) ? project : { ...project, sidebarCollapsed: next.has(project.id) }
    ));
    useProjectsStore.setState({ projects: saved });
    void updateDesktopSettings({ projects: saved }).catch(() => undefined);
  };
  const commit = (next: Set<string>) => {
    folded.set(next);
    save(next);
  };
  const adopt = () => {
    if (!awaitingServer) return;
    awaitingServer = false;
    const made = choices;
    choices = NO_CHOICES;
    getDeferredSafeStorage().removeItem(pendingKey());
    const next = made.bulk === null ? withSaved(untracked(folded)) : new Set(made.bulk ? allIds() : []);
    for (const [id, fold] of made.byProject) {
      if (fold) next.add(id);
      else next.delete(id);
    }
    folded.set(next);
    if (made.bulk !== null || made.byProject.size > 0) save(next);
  };

  start();
  const hasServerSnapshot = select(useProjectsStore, (state) => state.hasServerSnapshot);
  effect(() => {
    if (!hasServerSnapshot()) return;
    let current = true;
    queueMicrotask(() => { if (current) adopt(); });
    return () => { current = false; };
  });
  cleanup(subscribeRuntimeEndpointChanged(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey === previousRuntimeKey) return;
    const made = choices;
    start();
    if (!isTransientRuntimeKey(previousRuntimeKey)) return;
    getDeferredSafeStorage().removeItem(pendingKey(previousRuntimeKey));
    if (made.bulk !== null || made.byProject.size > 0) remember(made);
  }));

  return {
    folded,
    toggle: (projectId: string) => {
      const next = new Set(untracked(folded));
      const fold = !next.delete(projectId);
      if (fold) next.add(projectId);
      remember({ bulk: choices.bulk, byProject: new Map(choices.byProject).set(projectId, fold) });
      commit(next);
    },
    setAll: (fold: boolean) => {
      remember({ bulk: fold, byProject: new Map() });
      commit(new Set(fold ? allIds() : []));
    },
  };
}

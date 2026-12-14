import { cleanup, effect } from "nsh";

import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";

import { t } from "../../lib/i18n";
import { toast } from "../toast";

// Port of components/sections/projects/useProjectIdentityAutoSave.ts. The owner passes the same
// form accessor its header and tabs read, so every queued save holds the snapshot (draft, picked
// icon, removal) the user saw, and the save handler that belonged to that project when queued.

type SaveFn = (data: ProjectIdentitySaveData) => void | Promise<void>;

export type AutoSaveForm = {
  projectId: string | null;
  name: string;
  hasChanges: boolean;
  pendingUploadIconFile: File | null;
  pendingRemoveImageIcon: boolean;
  prepareSaveData: (options?: { silent?: boolean; skipIconChanges?: boolean }) => Promise<ProjectIdentitySaveData | null>;
};

type SaveSnapshot = Pick<AutoSaveForm, "projectId" | "prepareSaveData" | "pendingUploadIconFile" | "pendingRemoveImageIcon"> & {
  onSave: SaveFn;
  onError: () => void;
};

const AUTO_SAVE_DELAY_MS = 450;
const projectSaveTails = new Map<string | null, Promise<void>>();

export function bindProjectIdentityAutoSave(form: () => AutoSaveForm, onSave: () => SaveFn) {
  const pending = new Map<string | null, SaveSnapshot>();
  let savingProject: string | null | undefined;
  let lastSaved: { projectId: string | null; data: string } | null = null;

  const flushPending = async (): Promise<void> => {
    if (savingProject !== undefined || !pending.size) return;
    const projectId = pending.keys().next().value;
    if (projectId === undefined) return;
    savingProject = projectId;
    const previous = projectSaveTails.get(projectId);
    let release = () => {};
    const finished = new Promise<void>((resolve) => { release = resolve; });
    projectSaveTails.set(projectId, finished);
    let prepared: SaveSnapshot | null = null;
    try {
      if (previous) await previous;
      while (pending.has(projectId)) {
        const snapshot = pending.get(projectId);
        if (!snapshot) break;
        pending.delete(projectId);
        try {
          const skipIconChanges = prepared !== null
            && prepared.projectId === snapshot.projectId
            && prepared.pendingUploadIconFile === snapshot.pendingUploadIconFile
            && prepared.pendingRemoveImageIcon === snapshot.pendingRemoveImageIcon;
          const data = await snapshot.prepareSaveData({ silent: true, skipIconChanges });
          if (!data) continue;
          prepared = snapshot;
          const serialized = JSON.stringify(data);
          if (lastSaved?.projectId === snapshot.projectId && lastSaved.data === serialized) continue;
          await snapshot.onSave(data);
          lastSaved = { projectId: snapshot.projectId, data: serialized };
        } catch {
          snapshot.onError();
        }
      }
    } finally {
      release();
      if (projectSaveTails.get(projectId) === finished) projectSaveTails.delete(projectId);
      savingProject = undefined;
      if (pending.size) void flushPending();
    }
  };

  effect(() => {
    const current = form();
    const save = onSave();
    if (!current.hasChanges) lastSaved = null;
    if ((!current.hasChanges && savingProject !== current.projectId) || !current.name.trim()) {
      pending.delete(current.projectId);
      return;
    }
    pending.set(current.projectId, {
      projectId: current.projectId,
      prepareSaveData: current.prepareSaveData,
      pendingUploadIconFile: current.pendingUploadIconFile,
      pendingRemoveImageIcon: current.pendingRemoveImageIcon,
      onSave: save,
      onError: () => toast.error(t("settings.projects.page.toast.saveFailed")),
    });
    const timer = setTimeout(() => void flushPending(), AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  });

  cleanup(() => { void flushPending(); });
}

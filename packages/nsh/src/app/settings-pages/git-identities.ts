import { signal } from "nsh";
import { z } from "zod";
import type { Accessor } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { gitIdentityProfileIdSchema, gitIdentityProfileSchema, gitIdentityProfilesSchema, gitIdentitySummarySchema } from "@/lib/api/git-identity";
import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { loadDesktopSettings, reportSettingsSaveState, updateDesktopSettings } from "@/lib/persistence";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

import type { GitIdentitiesData } from "../../ui/git-page";
import type { GitIdentityProfileDraft } from "../../ui/git-identity-editor-dialog";


export type GitIdentities = {
  data: Accessor<GitIdentitiesData>;
  load: () => void;
  deleteProfile: (id: string) => Promise<boolean>;
  getProfileById: (id: string) => GitIdentityProfile | undefined;
  createProfile: (draft: GitIdentityProfileDraft) => Promise<boolean>;
  updateProfile: (id: string, draft: GitIdentityProfileDraft) => Promise<boolean>;
  setDefaultGitIdentityId: (id: string | null) => Promise<boolean>;
};

const defaultIdentityIdSchema = z.union([gitIdentityProfileIdSchema, z.literal("")])
  .nullable()
  .transform((value) => value || null);

const EMPTY: GitIdentitiesData = { profiles: [], globalIdentity: null, defaultGitIdentityId: null };

function gitApi() {
  const git = getRegisteredRuntimeAPIs()?.git;
  if (!git) throw new Error("The runtime has no git API");
  return git;
}

export function createGitIdentities(): GitIdentities {
  const data = signal<GitIdentitiesData>(EMPTY);
  let profilesRead = 0;
  let globalRead = 0;
  let defaultRead = 0;
  let defaultWrite = 0;
  let profilesWrite = 0;

  const loadProfiles = async () => {
    const current = captureRuntimeInstance();
    const mine = ++profilesRead;
    const writes = profilesWrite;
    try {
      const profiles = gitIdentityProfilesSchema.parse(await gitApi().getGitIdentities());
      if (!current() || mine !== profilesRead || writes !== profilesWrite) return;
      data.update((state) => ({ ...state, profiles }));
    } catch (error) {
      if (current()) console.error("Failed to load git identities:", error);
    }
  };

  const loadGlobalIdentity = async () => {
    const current = captureRuntimeInstance();
    const mine = ++globalRead;
    try {
      const git = gitApi();
      if (!git.getGlobalGitIdentity) throw new Error("The runtime cannot read the global git identity");
      const raw = await git.getGlobalGitIdentity();
      const summary = raw === null ? null : gitIdentitySummarySchema.parse(raw);
      if (!current() || mine !== globalRead) return;
      const globalIdentity: GitIdentityProfile = {
        id: "global",
        name: summary?.userName ?? "",
        userName: summary?.userName ?? "",
        userEmail: summary?.userEmail ?? "",
        color: "info",
        icon: "fingerprint",
      };
      data.update((state) => ({ ...state, globalIdentity }));
    } catch (error) {
      if (current()) console.error("Failed to load global git identity:", error);
    }
  };

  const loadDefault = async () => {
    const current = captureRuntimeInstance();
    const mine = ++defaultRead;
    const writes = defaultWrite;
    try {
      const settings = await loadDesktopSettings();
      if (!current() || mine !== defaultRead || writes !== defaultWrite) return;
      const defaultGitIdentityId = defaultIdentityIdSchema.parse(settings?.defaultGitIdentityId ?? null);
      data.update((state) => ({ ...state, defaultGitIdentityId }));
    } catch (error) {
      if (current()) console.warn("Failed to load default git identity setting:", error);
    }
  };

  const writeProfile = async (id: string, write: () => Promise<GitIdentityProfile>, merge: (profiles: readonly GitIdentityProfile[], saved: GitIdentityProfile) => GitIdentityProfile[], failure: string) => {
    const current = captureRuntimeInstance();
    const mine = ++profilesWrite;
    try {
      reportSettingsSaveState("saving");
      const saved = gitIdentityProfileSchema.parse(await write());
      if (saved.id !== id) throw new Error("The saved Git identity profile ID does not match the request");
      if (!current() || mine !== profilesWrite) return false;
      data.update((state) => ({ ...state, profiles: merge(state.profiles, saved) }));
      reportSettingsSaveState("saved");
      return true;
    } catch (error) {
      if (!current() || mine !== profilesWrite) return false;
      reportSettingsSaveState("error");
      console.error(failure, error);
      return false;
    }
  };

  return {
    data,
    getProfileById: (id) => {
      const state = data();
      return id === "global" ? state.globalIdentity ?? undefined : state.profiles.find((profile) => profile.id === id);
    },
    createProfile: (draft) => {
      const profile: GitIdentityProfile = {
        ...draft,
        id: draft.id || `profile-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        color: draft.color || "keyword",
        icon: draft.icon || "branch",
      };
      return writeProfile(profile.id, () => gitApi().createGitIdentity(profile),
        (profiles, saved) => [...profiles.filter((entry) => entry.id !== saved.id), saved],
        "Failed to create git identity profile:");
    },
    updateProfile: (id, draft) => {
      const existing = data().profiles.find((profile) => profile.id === id);
      if (!existing) return Promise.resolve(false);
      return writeProfile(id, () => gitApi().updateGitIdentity(id, { ...existing, ...draft, id }),
        (profiles, saved) => profiles.map((profile) => profile.id === id ? saved : profile),
        "Failed to update git identity profile:");
    },
    load: () => {
      void loadProfiles();
      void loadGlobalIdentity();
      void loadDefault();
    },
    deleteProfile: async (id) => {
      const current = captureRuntimeInstance();
      const mine = ++profilesWrite;
      try {
        reportSettingsSaveState("saving");
        await gitApi().deleteGitIdentity(id);
        if (!current() || mine !== profilesWrite) return false;
        data.update((state) => ({
          ...state,
          profiles: state.profiles.filter((profile) => profile.id !== id),
          defaultGitIdentityId: state.defaultGitIdentityId === id ? null : state.defaultGitIdentityId,
        }));
        reportSettingsSaveState("saved");
        return true;
      } catch (error) {
        if (!current()) return false;
        reportSettingsSaveState("error");
        console.error("Failed to delete git identity:", error);
        return false;
      }
    },
    setDefaultGitIdentityId: async (id) => {
      const current = captureRuntimeInstance();
      const mine = ++defaultWrite;
      try {
        const value = defaultIdentityIdSchema.parse(id);
        await updateDesktopSettings({ defaultGitIdentityId: value ?? "" });
        if (!current() || mine !== defaultWrite) return false;
        data.update((state) => ({ ...state, defaultGitIdentityId: value }));
        return true;
      } catch (error) {
        if (current() && mine === defaultWrite) console.error("Failed to save default git identity setting:", error);
        return false;
      }
    },
  };
}

import { computed } from "nsh";
import type { Accessor } from "nsh";

import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";

import { select } from "../../state/bind";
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

export function createGitIdentities(): GitIdentities {
  const profiles = select(useGitIdentitiesStore, (state) => state.profiles);
  const globalIdentity = select(useGitIdentitiesStore, (state) => state.globalIdentity);
  const defaultGitIdentityId = select(useGitIdentitiesStore, (state) => state.defaultGitIdentityId);
  const store = useGitIdentitiesStore.getState();
  return {
    data: computed(() => ({
      profiles: profiles(),
      globalIdentity: globalIdentity(),
      defaultGitIdentityId: defaultGitIdentityId(),
    })),
    load: () => {
      void store.loadProfiles();
      void store.loadGlobalIdentity();
      void store.loadDefaultGitIdentityId();
    },
    getProfileById: store.getProfileById,
    createProfile: store.createProfile,
    updateProfile: store.updateProfile,
    deleteProfile: store.deleteProfile,
    setDefaultGitIdentityId: store.setDefaultGitIdentityId,
  };
}

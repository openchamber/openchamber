import { signal, View } from "nsh";

import { GitPage } from "../../src/ui/git-page";
import { GIT_PAGE_DEFAULT_ID, gitPageGlobalIdentity, gitPageProfiles, gitPageStates } from "../../src/ui/git-page.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function GitPageFrame(props: { id: string }) {
  const defaultId = signal<string | null>(GIT_PAGE_DEFAULT_ID);
  const profiles = signal(gitPageProfiles);
  return (
    <GitPage
      testID={props.id}
      identities={{ profiles: profiles(), globalIdentity: gitPageGlobalIdentity, defaultGitIdentityId: defaultId() }}
      loadIdentities={probe(`${props.id}:load`)}
      setDefaultGitIdentityId={(next) => {
        probe(`${props.id}:default:${next ?? "none"}`)();
        defaultId.set(next);
        return Promise.resolve(true);
      }}
      deleteProfile={(id) => {
        probe(`${props.id}:delete:${id}`)();
        profiles.set(profiles().filter((profile) => profile.id !== id));
        return Promise.resolve(true);
      }}
      connectedAccountIds={() => []}
    />
  );
}

export function GitPageFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {gitPageStates.map(({ id, width, height, direction }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <GitPageFrame id={id} />
        </View>
      ))}
      <Toaster />
    </View>
  );
}

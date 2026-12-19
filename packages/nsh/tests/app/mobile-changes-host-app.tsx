import { mount, signal, Text, View } from "nsh";

import type { FileEntry } from "@/components/views/diffView/types";

import { Button } from "../../src/ui/button";
import { MobileChangesSurface } from "../../src/ui/mobile-changes-surface";
import type { MobileChangesModel, MobileChangesSurfaceProps } from "../../src/ui/mobile-changes-surface";

// The phone's Changes with the host holding the mode and the opened file, as the workspace does. "Request" is a file
// the chat asked for, "Found" its answer; "Newer turn" starts reading a later turn over the one shown.
type Navigation = NonNullable<MobileChangesModel["navigation"]>;

const DIRECTORY = "/work/app";
const FILES: FileEntry[] = [{ path: "src/first.ts", index: " ", working_dir: "M", insertions: 1, deletions: 0, isNew: false }];
const REPOSITORY = {
  gitDirectory: DIRECTORY, rootIsGitRepo: true, nestedRepos: [], nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null,
} satisfies MobileChangesSurfaceProps["repository"];

function HostedChanges() {
  const mode = signal<Navigation["mode"]>("turn");
  const route = signal<Navigation["route"]>({ type: "list" });
  const turnPending = signal(false);
  const settled = signal(true);
  const model: MobileChangesModel = {
    isGitRepo: true,
    get navigation() {
      return {
        mode: mode(), route: route(), turnPending: turnPending(), unreviewedOnly: false, setUnreviewedOnly: () => {},
        changeMode: (next) => { mode.set(next); route.set({ type: "list" }); },
        setRoute: route.set,
      } satisfies Navigation;
    },
    get turn() {
      return { files: FILES, data: new Map(), loaded: true, settled: settled(), reviewed: new Set<string>(), toggleReview: () => {}, retry: () => {} };
    },
  };
  return (
    <View class="flex-1">
      <View class="h-10 flex-row gap-2">
        <Button testID="request" label="Request" onPress={() => turnPending.set(true)} />
        <Button testID="found" label="Found" onPress={() => { turnPending.set(false); route.set({ type: "turn", path: "src/first.ts" }); }} />
        <Button testID="newer" label="Newer turn" onPress={() => settled.set(false)} />
        <Text>{`${mode()} ${route().type}`}</Text>
      </View>
      <View class="min-h-0 flex-1">
        <MobileChangesSurface testID="changes" rootDirectory={DIRECTORY} repository={REPOSITORY} model={model} visible />
      </View>
    </View>
  );
}

mount(HostedChanges);

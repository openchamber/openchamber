import { View } from "nsh";

import { ExtensionFoldersSection, ExtensionInstallFolders } from "../../src/ui/extension-folders-field";
import {
  extensionFoldersDisplay,
  extensionFoldersFieldStates,
  extensionFoldersGuest,
} from "../../src/ui/extension-folders-field.states";
import { probe } from "../probe";

export function ExtensionFoldersFieldFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {extensionFoldersFieldStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "section" ? (
            <ExtensionFoldersSection
              testID={state.id}
              guest={extensionFoldersGuest(state.id, state.folders)}
              busy={state.busy}
              formatPath={extensionFoldersDisplay}
              setGuestFolders={(_id, folders) => {
                probe(`save:${state.id}:${folders.join("|")}`)();
                return Promise.resolve(true);
              }}
              reloadGuestCatalog={() => Promise.resolve()}
            />
          ) : (
            <ExtensionInstallFolders
              testID={state.id}
              folders={state.folders}
              draft={state.draft}
              onDraftChange={(draft) => probe(`draft:${state.id}:${draft}`)()}
              onChange={(folders) => probe(`change:${state.id}:${folders.join("|")}`)()}
              formatPath={extensionFoldersDisplay}
            />
          )}
        </View>
      ))}
    </View>
  );
}

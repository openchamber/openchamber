import { View } from "nsh";

import { AdditionalRemoteGrants, AuxiliaryBindingSettings } from "../../src/ui/repository-binding-editors";
import { REPOSITORY_BINDING_DIRECTORY, repositoryBindingEditorsStates } from "../../src/ui/repository-binding-editors.states";
import { probe } from "../probe";

export function RepositoryBindingEditorsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {repositoryBindingEditorsStates.map(({ id, width, direction, editor }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          {editor === "auxiliary" ? (
            <AuxiliaryBindingSettings testID={id} directory={REPOSITORY_BINDING_DIRECTORY} loadIdentities={probe(`${id}:load-identities`)} />
          ) : (
            <AdditionalRemoteGrants testID={id} directory={REPOSITORY_BINDING_DIRECTORY} canConfigureTransportBinding />
          )}
        </View>
      ))}
    </View>
  );
}

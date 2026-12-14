import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { NodePlanView } from "../../src/ui/node-plan-view";
import { nodePlanViewStates } from "../../src/ui/node-plan-view.states";
import { probe } from "../probe";

export function NodePlanViewFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  addTranslations({ fr: { "planView.error.loadFailed": french["planView.error.loadFailed"] } });
  setLocale("fr");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {nodePlanViewStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <NodePlanView testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

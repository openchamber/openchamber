import { host, View } from "nsh";

import { WebSearchConsentCard, WebSearchConsentDock } from "../../src/ui/web-search-consent";
import { WEB_SEARCH_CONSENT_OFFLINE_PARAM, webSearchConsentForm, webSearchConsentStates } from "../../src/ui/web-search-consent.states";
import type { WebSearchConsentState } from "../../src/ui/web-search-consent.states";
import { probe } from "../probe";

const actionsOf = ({ id, consent }: WebSearchConsentState) => ({
  form: webSearchConsentForm(id),
  consent,
  offline: host.params[WEB_SEARCH_CONSENT_OFFLINE_PARAM] === "true",
  replyToForm: async (_session: string, _form: string, answer: Record<string, string>) => probe(`${id}:reply:${Object.values(answer).join(",")}`)(),
  cancelForm: async () => probe(`${id}:cancel`)(),
});

export function WebSearchConsentFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {webSearchConsentStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "card" ? <WebSearchConsentCard testID={state.id} {...actionsOf(state)} /> : null}
        </View>
      ))}
      <View class="absolute top-0 left-[640px]">
        {webSearchConsentStates.filter(({ kind }) => kind === "dock").map((state) => (
          <View class="mt-40" style={{ width: state.width, direction: state.direction }}>
            <WebSearchConsentDock testID={state.id} {...actionsOf(state)} isFromSubagent={state.fromSubagent} />
          </View>
        ))}
      </View>
    </View>
  );
}

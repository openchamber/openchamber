import { host, View } from "nsh";

import { WebSearchConsentCard, WebSearchConsentDock } from "../../src/ui/web-search-consent";
import { WEB_SEARCH_CONSENT_OFFLINE_PARAM, webSearchConsentForm, webSearchConsentStates } from "../../src/ui/web-search-consent.states";
import { probe } from "../probe";

export function WebSearchConsentFixture() {
  const offline = host.params[WEB_SEARCH_CONSENT_OFFLINE_PARAM] === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {webSearchConsentStates.map(({ id, width, direction, kind, consent, fromSubagent }) => {
        const actions = {
          form: webSearchConsentForm(id),
          consent,
          offline,
          replyToForm: async (_session: string, _form: string, answer: Record<string, string>) => probe(`${id}:reply:${Object.values(answer).join(",")}`)(),
          cancelForm: async () => probe(`${id}:cancel`)(),
        };
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            {kind === "card"
              ? <WebSearchConsentCard testID={id} {...actions} />
              : <WebSearchConsentDock testID={id} {...actions} isFromSubagent={fromSubagent} />}
          </View>
        );
      })}
    </View>
  );
}

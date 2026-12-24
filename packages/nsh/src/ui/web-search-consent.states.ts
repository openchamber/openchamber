import type { FormRequest } from "@/lib/opencode/model";
import type { WebSearchConsent } from "@/lib/opencode/websearch";

export type WebSearchConsentState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "card" | "dock";
  consent: WebSearchConsent;
  fromSubagent?: boolean;
};

export const WEB_SEARCH_CONSENT_OFFLINE_PARAM = "offline";

export const webSearchConsentForm = (id: string): FormRequest => ({ id: `form-${id}`, sessionID: "session-1", title: "Web search", fields: [{ key: "choice", type: "boolean" }] });

const CHOICE: WebSearchConsent = {
  step: "choice",
  fieldKey: "choice",
  options: [{ value: "allow", label: "Allow" }, { value: "choose", label: "Choose" }, { value: "disable", label: "Disable" }],
};

const PROVIDER: WebSearchConsent = {
  step: "provider",
  fieldKey: "provider",
  options: [{ value: "exa", label: "Exa" }, { value: "brave", label: "Brave Search" }, { value: "perplexity", label: "Perplexity" }],
};

export const webSearchConsentStates: readonly WebSearchConsentState[] = [
  { id: "web-search-consent-card-choice", width: 640, direction: "ltr", kind: "card", consent: CHOICE },
  { id: "web-search-consent-card-provider", width: 640, direction: "ltr", kind: "card", consent: PROVIDER },
  { id: "web-search-consent-dock-choice", width: 640, direction: "ltr", kind: "dock", consent: CHOICE },
  { id: "web-search-consent-dock-provider", width: 640, direction: "ltr", kind: "dock", consent: PROVIDER },
  { id: "web-search-consent-narrow", width: 330, direction: "ltr", kind: "card", consent: CHOICE },
  { id: "web-search-consent-rtl", width: 640, direction: "rtl", kind: "card", consent: CHOICE },
];

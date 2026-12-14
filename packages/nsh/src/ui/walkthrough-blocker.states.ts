import type { WalkthroughBlockedState, WalkthroughModel } from "@/lib/walkthrough/types";

export type WalkthroughBlockerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    reason: WalkthroughBlockedState;
    model?: WalkthroughModel;
    requiredChars?: number;
    availableChars?: number;
  };
};

const MODEL: WalkthroughModel = { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" };
const LONG_MODEL: WalkthroughModel = { providerID: "a-provider-with-a-rather-long-identifier", modelID: "a-model-name-that-keeps-going-past-the-panel" };

export const walkthroughBlockerStates: readonly WalkthroughBlockerState[] = [
  { id: "walkthrough-blocker-no-model", width: 480, direction: "ltr", props: { reason: "no-model" } },
  { id: "walkthrough-blocker-no-provider-login", width: 480, direction: "ltr", props: { reason: "no-provider-login", model: MODEL } },
  { id: "walkthrough-blocker-empty-diff", width: 480, direction: "ltr", props: { reason: "empty-diff" } },
  { id: "walkthrough-blocker-only-generated", width: 480, direction: "ltr", props: { reason: "only-generated" } },
  { id: "walkthrough-blocker-server-unsupported", width: 480, direction: "ltr", props: { reason: "server-unsupported" } },
  { id: "walkthrough-blocker-too-small", width: 480, direction: "ltr", props: { reason: "context-too-small", model: MODEL, requiredChars: 412_300, availableChars: 128_000 } },
  { id: "walkthrough-blocker-too-small-unknown", width: 480, direction: "ltr", props: { reason: "context-too-small", requiredChars: 412_300, availableChars: 128_000 } },
  { id: "walkthrough-blocker-refused", width: 480, direction: "ltr", props: { reason: "context-too-small", model: MODEL } },
  { id: "walkthrough-blocker-structured", width: 480, direction: "ltr", props: { reason: "structured-output-unsupported", model: MODEL } },
  { id: "walkthrough-blocker-structured-unknown", width: 480, direction: "ltr", props: { reason: "structured-output-unsupported" } },
  { id: "walkthrough-blocker-exhausted", width: 480, direction: "ltr", props: { reason: "output-exhausted" } },
  { id: "walkthrough-blocker-long", width: 480, direction: "ltr", props: { reason: "output-exhausted", model: LONG_MODEL } },
  { id: "walkthrough-blocker-narrow", width: 240, direction: "ltr", props: { reason: "empty-diff" } },
  { id: "walkthrough-blocker-rtl", width: 480, direction: "rtl", props: { reason: "structured-output-unsupported", model: MODEL } },
];

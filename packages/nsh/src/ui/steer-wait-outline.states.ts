import type { RoundedBox } from "@/hooks/useRoundedBox";

export const steerWaitTranslationKey = "chat.messageBody.status.waitingForAgent";

export type SteerWaitOutlineState = {
  id: string;
  direction: "ltr" | "rtl";
  box: RoundedBox;
  collapsed?: boolean;
  message?: string;
  translation?: typeof steerWaitTranslationKey;
};

const bubble = { topLeft: 12, topRight: 12, bottomRight: 4, bottomLeft: 12 };

export const steerWaitOutlineStates: readonly SteerWaitOutlineState[] = [
  { id: "steer-wait-outline-base", direction: "ltr", box: { ...bubble, width: 320, height: 46 } },
  {
    id: "steer-wait-outline-narrow",
    direction: "ltr",
    box: { ...bubble, width: 160, height: 126 },
    message: "Please check the test results and let me know which cases still need a fix.",
  },
  {
    id: "steer-wait-outline-rtl",
    direction: "rtl",
    box: { ...bubble, width: 320, height: 46 },
    translation: steerWaitTranslationKey,
  },
  {
    id: "steer-wait-outline-empty",
    direction: "ltr",
    box: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0, width: 0, height: 0 },
    collapsed: true,
  },
];

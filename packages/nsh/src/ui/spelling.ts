import { platform } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";

const PHONE_SYSTEM = platform.os === "ios" || platform.os === "android";

export const followsSpellcheckSetting = (mobile: () => boolean | undefined, phoneSystem = PHONE_SYSTEM) => {
  const enabled = select(useUIStore, (state) => state.inputSpellcheckEnabled);
  return () => phoneSystem || mobile() === true || enabled();
};

export const fieldAutoCorrect = (spellCheck: boolean | undefined, autoCorrect: "on" | "off" | undefined, phoneSystem = PHONE_SYSTEM) =>
  phoneSystem ? autoCorrect === "on" : spellCheck === true;
